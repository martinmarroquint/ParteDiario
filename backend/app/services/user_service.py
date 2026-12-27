import json
import logging
import time
from typing import Optional

from app.models.user import User, UserCreate, UserUpdate
from app.services.sheets_service import GoogleSheetsService
from app.utils.security import hash_password, hash_password_sha256, hash_password_bcrypt, generate_salt

logger = logging.getLogger(__name__)

# Nombre de la hoja de usuarios en Google Sheets
HOJA_USUARIOS = "USUARIOS_OCR"


class UserService:
    
    # Cache de get_user_by_id: cada peticion autenticada leia USUARIOS_OCR
    # (get_current_user) — con varios dispositivos y el polling de presencia
    # eso saturaba la API de Google Sheets (502). TTL corto: los cambios de
    # rol/estado toman efecto en <30s y el login SIEMPRE lee fresco
    # (get_user_by_usuario no se cachea).
    CACHE_TTL_SECONDS = 30
    
    def __init__(self, sheets_service: GoogleSheetsService):
        self.sheets = sheets_service
        self._cache: dict[int, tuple[float, User]] = {}
    
    def _cache_get(self, user_id: int) -> Optional[User]:
        item = self._cache.get(user_id)
        if item and (time.time() - item[0]) < self.CACHE_TTL_SECONDS:
            return item[1]
        return None
    
    def _cache_set(self, user_id: int, user: User) -> None:
        self._cache[user_id] = (time.time(), user)
    
    def ultimo_conocido(self, user_id: int, max_edad: float = 8 * 3600) -> Optional[User]:
        """Ultimo dato bueno del usuario aunque el TTL haya vencido.

        Se usa SOLO si Google Sheets no responde: mejor validar con el dato de
        hace unos minutos que cerrarle la sesion a alguien por un corte de la
        API. Nunca mas antiguo que la duracion de una sesion (8 h).
        """
        item = self._cache.get(user_id)
        if item and (time.time() - item[0]) < max_edad:
            return item[1]
        return None

    def _cache_del(self, user_id: int) -> None:
        self._cache.pop(user_id, None)
    
    async def get_user_by_id(self, user_id: int) -> Optional[User]:
        """Get user by ID (con cache TTL para no saturar Google Sheets)."""
        cached = self._cache_get(user_id)
        if cached is not None:
            return cached
        todas = await self.sheets.get_range(HOJA_USUARIOS)
        if not todas:
            # get_range devuelve [] cuando Google Sheets falla (cuota 429,
            # timeout, red). La hoja de usuarios NUNCA esta vacia (tiene
            # cabecera), asi que esto es un fallo temporal, no "usuario
            # inexistente". Antes se devolvia None -> 401 -> el navegador
            # cerraba la sesion de los usuarios conectados.
            raise RuntimeError("No se pudo leer la hoja de usuarios (temporal)")
        rows = [r for r in todas if len(r) > 0 and r[0] == str(user_id)]
        if not rows:
            return None
        user = self._row_to_user(rows[0])
        self._cache_set(user_id, user)
        return user
    
    async def get_user_by_usuario(self, usuario: str) -> Optional[User]:
        """Get user by login username (DNI)."""
        todas = await self.sheets.get_range(HOJA_USUARIOS)
        if not todas:
            # Google no respondio: NO es "credenciales invalidas" (antes el
            # usuario creia que su clave estaba mal y probaba otras hasta
            # bloquear la cuenta).
            raise RuntimeError("No se pudo leer la hoja de usuarios (temporal)")
        row = next((r for r in todas if len(r) > 3 and r[3] == usuario), None)
        if not row:
            return None
        return self._row_to_user(row)
    
    async def get_all_users(self, activo: Optional[bool] = None) -> list[User]:
        """Get all users with optional filter."""
        rows = await self.sheets.get_range(HOJA_USUARIOS)
        users = []
        for row in rows[1:] if len(rows) > 0 else []:  # Skip header
            if len(row) >= 8:
                user = self._row_to_user(row)
                if activo is None or user.activo == activo:
                    users.append(user)
        return users
    
    async def create_user(self, user_data: UserCreate) -> User:
        """Create a new user."""
        existing = await self.get_user_by_usuario(user_data.usuario)
        if existing:
            raise ValueError(f"El nombre de usuario '{user_data.usuario}' ya existe")
        
        all_users = await self.get_all_users()
        next_id = max([u.id for u in all_users], default=0) + 1
        
        # bcrypt — secure password hashing (Apps Script no longer needs to verify)
        hashed_password = hash_password_bcrypt(user_data.password)
        
        row = [
            next_id,                                # A: id_usuario
            user_data.nombre,                       # B: nombre_completo
            user_data.correo,                       # C: email
            user_data.usuario,                      # D: usuario (DNI)
            hashed_password,                        # E: password_hash (bcrypt)
            "",                                     # F: salt (not needed for bcrypt)
            ",".join(str(r) for r in user_data.roles),  # G: rol
            json.dumps(user_data.areas),            # H: areas_json
            "",                                     # I: fecha_creacion
            "",                                     # J: ultimo_acceso
            "0",                                    # K: intentos_fallidos
            "",                                     # L: bloqueado_hasta
            "TRUE",                                 # M: activo (nuevo usuario siempre activo)
            "TRUE",                                 # N: requiere_cambio_password
            json.dumps(user_data.areas_consulta),   # O: areas_consulta_json (solo lectura)
        ]
        
        await self.sheets.append_row(HOJA_USUARIOS, row)
        self._cache_del(next_id)
        
        return User(
            id=next_id,
            nombre=user_data.nombre,
            usuario=user_data.usuario,
            correo=user_data.correo,
            grado=getattr(user_data, 'grado', ''),
            dni=getattr(user_data, 'dni', ''),
            activo=getattr(user_data, 'activo', True),
            roles=user_data.roles,
            areas=user_data.areas,
            areas_consulta=user_data.areas_consulta,
        )
    
    async def update_user(self, user_id: int, user_data: UserUpdate) -> User:
        """Update user fields."""
        user = await self.get_user_by_id(user_id)
        if not user:
            raise ValueError("Usuario no encontrado")
        
        row_index = await self.sheets.find_row_index(HOJA_USUARIOS, 0, str(user_id))
        if not row_index:
            raise ValueError("Usuario no encontrado en la hoja")
        
        # Columnas de USUARIOS_OCR. Todo en UNA llamada a Apps Script: antes
        # eran hasta 7 llamadas en serie (~2 s cada una) al editar un usuario.
        celdas = {}
        if user_data.nombre is not None:
            celdas["B"] = user_data.nombre
        if user_data.correo is not None:
            celdas["C"] = user_data.correo
        if user_data.dni is not None:
            celdas["D"] = user_data.dni
        if user_data.roles is not None:
            celdas["G"] = ",".join(str(r) for r in user_data.roles)
        if user_data.areas is not None:
            celdas["H"] = json.dumps(user_data.areas)
        if user_data.activo is not None:
            celdas["M"] = "TRUE" if user_data.activo else "FALSE"
        if user_data.areas_consulta is not None:
            celdas["O"] = json.dumps(user_data.areas_consulta)
        if celdas:
            r = await self.sheets._apps_script_action("guardarLoteCeldas", {
                "hoja": HOJA_USUARIOS,
                "celdas": [{"fila": row_index, "columna": c, "valor": v} for c, v in celdas.items()],
            })
            if isinstance(r, dict) and r.get("success") is False:
                raise RuntimeError(r.get("error") or "No se pudo guardar el usuario")

        self._cache_del(user_id)
        return await self.get_user_by_id(user_id)
    
    async def update_user_field(self, user_id: int, field: str, value: str) -> bool:
        """Update a single field for a user."""
        row_index = await self.sheets.find_row_index(HOJA_USUARIOS, 0, str(user_id))
        if not row_index:
            return False
        
        # Mapeo de campos a columnas en USUARIOS_OCR (14 columnas)
        field_columns = {
            "nombre": "B",
            "usuario": "D",
            "password": "E",
            "correo": "C",
            "roles": "G",
            "areas": "H",
            "areas_consulta": "O",
            "dni": "D",
            "activo": "M",
            "requiere_cambio_password": "N",
            "salt": "F",
            "intentos_fallidos": "K",
            "bloqueado_hasta": "L",
        }
        
        col = field_columns.get(field)
        if not col:
            logger.warning(f"Unknown field: {field}")
            return False
        
        await self.sheets.update_cell(HOJA_USUARIOS, f"{col}{row_index}", value)
        self._cache_del(user_id)
        return True
    
    async def delete_user(self, user_id: int) -> bool:
        """Deactivate a user (soft delete)."""
        return await self.update_user_field(user_id, "activo", "FALSE")
    
    async def toggle_user_active(self, user_id: int) -> Optional[bool]:
        """Toggle user active status."""
        user = await self.get_user_by_id(user_id)
        if not user:
            return None
        
        new_status = "FALSE" if user.activo else "TRUE"
        await self.update_user_field(user_id, "activo", new_status)
        return not user.activo
    
    def _row_to_user(self, row: list) -> User:
        """Convert a USUARIOS_OCR sheet row to a User model.
        
        Column mapping (14 columns):
        A (0): id_usuario
        B (1): nombre_completo
        C (2): email
        D (3): usuario (DNI)
        E (4): password_hash
        F (5): salt
        G (6): rol
        H (7): areas_json
        I (8): fecha_creacion
        J (9): ultimo_acceso
        K (10): intentos_fallidos
        L (11): bloqueado_hasta
        M (12): activo
        N (13): requiere_cambio
        O (14): areas_consulta_json (areas que solo puede ver)
        """
        def safe_get(index, default=""):
            return row[index] if len(row) > index else default
        
        # Mapeo de roles string a numerico
        ROL_MAP = {
            "admin": 4, "administrador": 4,
            "jefe_division": 3, "division": 3,
            "jefe_depto": 2, "departamento": 2, "depto": 2,
            "jefe_area": 1, "area": 1,
            "usuario": 0, "user": 0,
            "tramite_documentario": 5, "tramite": 5,
            "visualizador": 6, "visor": 6, "lector": 6, "viewer": 6,
            "solo_lectura": 6, "solo-lectura": 6,
            "direccion": 7, "dirección": 7, "director": 7,
        }
        
        # Parse roles from column G
        rol_str = safe_get(6, "0")
        roles = []
        for r in rol_str.split(","):
            r = r.strip()
            if not r:
                continue
            if r.isdigit():
                roles.append(int(r))
            elif r.lower() in ROL_MAP:
                roles.append(ROL_MAP[r.lower()])
        
        # Si no se pudo parsear, usar 0
        if not roles:
            roles = [0]
        # Direccion ve el rol como visualizador (todas las areas, solo lectura).
        if 7 in roles and 6 not in roles:
            roles.append(6)
        
        def parse_areas(texto) -> list[str]:
            texto = str(texto or "").strip()
            try:
                if texto.startswith("["):
                    return [str(a).strip() for a in json.loads(texto) if str(a).strip()]
            except (json.JSONDecodeError, TypeError):
                pass
            return [a.strip() for a in texto.split(",") if a.strip()]

        # Areas que gestiona (H) y areas que solo consulta (O)
        areas = parse_areas(safe_get(7, ""))
        areas_consulta = parse_areas(safe_get(14, ""))
        
        # Parse activo from column M
        activo_str = safe_get(12, "TRUE")
        activo = activo_str.upper() not in ("FALSE", "0", "NO")
        
        # Parse requiere_cambio from column N
        requiere_cambio_str = safe_get(13, "FALSE")
        requiere_cambio = requiere_cambio_str.upper() in ("TRUE", "1", "SI")
        
        # DNI is in column D (usuario field)
        dni = safe_get(3, "")
        
        return User(
            id=int(safe_get(0, "0")),
            nombre=safe_get(1, ""),
            usuario=safe_get(3, ""),  # DNI is the username
            password=safe_get(4, ""),
            correo=safe_get(2, ""),
            grado="",  # Grade not stored in USUARIOS_OCR
            dni=dni,
            activo=activo,
            roles=roles if roles else [0],
            areas=areas,
            areas_consulta=areas_consulta,
            creado_en=safe_get(8, ""),
            requiere_cambio_password=requiere_cambio,
            salt=safe_get(5, ""),  # Column F: salt
        )
