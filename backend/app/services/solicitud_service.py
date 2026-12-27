import asyncio
import json
import logging
import unicodedata
import uuid
from datetime import date
from typing import Optional

from app.models.solicitud import (
    Solicitud, SolicitudCreate, SolicitudApprove,
    SolicitudReject, SolicitudCancel, SolicitudStats,
    Participante, ParticipanteCambio,
)
from app.services.sheets_service import GoogleSheetsService
from app.services.user_service import UserService, HOJA_USUARIOS
from app.services.role_service import RoleService
from app.services.suplencia_service import SuplenciaService
from app.services.firma_solicitud import firmar_entrada, verificar as verificar_firmas
from app.utils.turnos import TURNO_NOMBRE, codigo_de_nombre, texto_vigente
from app.utils.dni import mismo_dni, norm_dni
from app.utils.constants import (
    ESTADO_PENDIENTE, ESTADO_APROBADO, ESTADO_DESAPROBADO, ESTADO_CANCELADO,
)
from app.utils.hojas import ANIO_LEGADO, nombre_hoja, hoy_lima, ahora_lima_iso

logger = logging.getLogger(__name__)

HOJA_SOLICITUDES = "SOLICITUDES"
MAX_ESCRITURAS_PARALELAS = 4

# Un lock por id de solicitud en creacion: dos envios con la misma clave no
# pueden crear dos filas aunque lleguen a la vez.
_LOCKS_CREACION: dict[str, asyncio.Lock] = {}

# Cabecera canonica de la hoja SOLICITUDES (coincide con el mapeo COL_* de abajo).
SOLICITUDES_HEADER = [
    "id", "solicitante_id", "solicitante_nombre", "solicitante_grado",
    "area_solicitante", "fecha_solicitud", "estado", "nivel_actual",
    "tipo_cambio", "participantes", "motivo", "pormenores", "hoja",
    "mes", "anio", "cadena", "historial", "creado_en", "actualizado_en",
    "solicitante_dni",
]

# SOLICITUDES sheet column mapping (A-T, 20 columns)
COL_ID = 0               # A
COL_SOLICITANTE_ID = 1   # B
COL_SOLICITANTE_NOMBRE = 2  # C
COL_SOLICITANTE_GRADO = 3   # D
COL_AREA_SOLICITANTE = 4    # E
COL_FECHA_SOLICITUD = 5     # F
COL_ESTADO = 6              # G
COL_NIVEL_ACTUAL = 7        # H
COL_TIPO_CAMBIO = 8         # I
COL_PARTICIPANTES = 9       # J
COL_MOTIVO = 10             # K
COL_PORMENORES = 11         # L
COL_HOJA = 12               # M
COL_MES = 13                # N
COL_ANIO = 14               # O
COL_CADENA = 15             # P
COL_HISTORIAL = 16          # Q
COL_CREADO_EN = 17          # R
COL_ACTUALIZADO_EN = 18     # S
COL_SOLICITANTE_DNI = 19    # T

# Nombre exacto del turno por codigo (respaldo para solicitudes creadas antes
# de que el frontend enviara turno_nuevo_nombre). La hoja del mes guarda el
# NOMBRE del turno, no el codigo.
_TURNO_NOMBRE = TURNO_NOMBRE  # catalogo unico: app/utils/turnos.py

# Mismos alias que UserService._row_to_user: antes faltaban 'jefe_depto',
# 'depto', 'division'... y ese jefe quedaba fuera de la cadena.
_ROL_MAP = {
    "usuario": 0, "user": 0,
    "jefe_area": 1, "area": 1,
    "jefe_departamento": 2, "jefe_depto": 2, "departamento": 2, "depto": 2,
    "jefe_division": 3, "division": 3,
    "admin": 4, "administrador": 4,
    "tramite_documentario": 5, "tramite": 5,
    # Solo lectura: nunca entra a una cadena de aprobacion.
    "visualizador": 6, "visor": 6, "lector": 6, "viewer": 6, "solo_lectura": 6,
    # Direccion: decide por TODAS las areas, despues de los jefes y antes del
    # Administrador (que solo registra el cambio en el rol).
    "direccion": 7, "dirección": 7, "director": 7,
}

NIVEL_DIRECCION = 7
NIVEL_ADMIN = 4
# Pasos que firman con contraseña (deciden). El compañero (0) y el
# Administrador (4) quedan sellados con su sesion.
NIVELES_CON_CLAVE = (1, 2, 3, NIVEL_DIRECCION)
CARGOS_NIVEL = {1: "Jefe de Área", 2: "Jefe de Departamento", 3: "Jefe de División"}


def _parse_roles(raw) -> list[int]:
    """Acepta '1', '1,2', 'jefe_area' o 'jefe_area,jefe_division'."""
    out: list[int] = []
    for parte in str(raw or "").replace(";", ",").split(","):
        p = parte.strip()
        if not p:
            continue
        if p.isdigit():
            out.append(int(p))
        elif p.lower() in _ROL_MAP:
            out.append(_ROL_MAP[p.lower()])
    return out


def _norm(texto) -> str:
    """Normaliza un nombre de area: mayusculas, sin tildes, espacios simples.

    La hoja tiene variantes del mismo nombre ('AREA' / 'ÁREA', 'ANESTESIOLOGIA'
    / 'ANESTECIOLOGIA'): comparar el string crudo hacia que la cadena se cayera
    a solo Administrador.
    """
    s = unicodedata.normalize("NFKD", str(texto or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.upper().split())


# Nombres de turno que el sistema reconoce (normalizados).
_NOMBRES_CONOCIDOS = {_norm(n) for n in _TURNO_NOMBRE.values()}


def _lima_hoy() -> date:
    """Fecha de hoy en hora de Peru (UTC-5, sin horario de verano)."""
    return hoy_lima()


def _hoja_mes(mes: int, anio: int = ANIO_LEGADO) -> str:
    """(1, 2026) -> 'ENERO'; (1, 2027) -> 'ENERO 2027'. Pestana del rol mensual."""
    return nombre_hoja(mes, anio)


# Valor de "sin turno" que manda el formulario de solicitud.
_SIN_TURNO = {"", "S/T", "SIN TURNO", "SIN ASIGNAR"}


def _mismo_turno(a, b) -> bool:
    """Mismo texto, o dos variantes del mismo turno ('CUMPLEAÑOS 🥳' y
    'CUMPLEAÑOS 🥳🥳🥳🥳', 'Mañana' y 'MAÑANA')."""
    if _norm(a) == _norm(b):
        return True
    ca, cb = codigo_de_nombre(a), codigo_de_nombre(b)
    return ca is not None and ca == cb


def _nombre_turno(codigo: str) -> str:
    """Codigo ('M') -> nombre tal como lo guarda la hoja ('MAÑANA')."""
    c = (codigo or "").strip()
    if c.upper() in _SIN_TURNO:
        return ""
    return _TURNO_NOMBRE.get(c.upper(), c)


def _col_letter(col_num: int) -> str:
    """Numero de columna 1-based -> letra Excel (1=A, 6=F)."""
    result = ""
    while col_num > 0:
        col_num, rem = divmod(col_num - 1, 26)
        result = chr(65 + rem) + result
    return result


class SolicitudService:

    def __init__(self, sheets_service: GoogleSheetsService):
        self.sheets = sheets_service
        self.user_service = UserService(sheets_service)
        self.role_service = RoleService(sheets_service)
        self.suplencias = SuplenciaService(sheets_service)
        from app.services.auth_service import AuthService  # evita import circular
        self.auth = AuthService(sheets_service)

    # ------------------------------------------------------------------
    # Chain builder
    # ------------------------------------------------------------------

    async def _build_cadena_aprobacion(
        self,
        area: str,
        excluir_user_id: int | None = None,
        excluir_nombre: str = "",
        incluir_admin: bool = True,
        nivel_minimo: int = 0,
    ) -> list[dict]:
        """Build approval chain from USUARIOS_OCR.

        Logic (mirrors servicioSolicitudes.js):
        1. Read all users from USUARIOS_OCR
        2. Keep users with rol 1-3 whose areas_json includes `area`
        3. Sort by role ascending (1 → 2 → 3)
        4. Deduplicate by nombre
        5. Always append Administrador (nivel 4)

        El solicitante NUNCA aprueba su propia solicitud: si es jefe de area,
        su nivel se omite y la cadena continua con el siguiente escalon. Si no
        queda ningun jefe, la cadena queda solo con el Administrador.

        Conducto regular: solo entran jefes de nivel SUPERIOR a `nivel_minimo`
        (el nivel de jefatura del solicitante). Un jefe de departamento no es
        validado por un jefe de area. Usuarios inactivos no entran (dejaban la
        solicitud trabada). Si una persona tiene varios niveles, entra UNA vez,
        en el mas alto.
        """
        rows = await self.sheets.get_range(HOJA_USUARIOS)
        if not rows:
            # get_range devuelve [] cuando falla la lectura: antes la cadena
            # quedaba solo con el Administrador y se saltaba a los jefes.
            raise RuntimeError(
                "No se pudo leer la lista de usuarios para armar la cadena de "
                "aprobacion. Intente nuevamente en unos segundos."
            )

        jefes = []
        hay_direccion = False
        nombres_direccion: list[str] = []
        area_norm = _norm(area)
        for row in rows[1:]:  # skip header
            if len(row) < 8:
                continue
            user_id = int(row[0]) if row[0].isdigit() else 0
            nombre = row[1].strip() if row[1] else ""
            roles = _parse_roles(row[6])

            # Direccion: cualquier usuario ACTIVO con ese cargo, de cualquier
            # area (no depende de areas_json). El solicitante no cuenta.
            if NIVEL_DIRECCION in roles and nombre:
                activo_d = str((row[12] if len(row) > 12 else "TRUE") or "TRUE").strip().upper()
                es_solicitante = (
                    (excluir_user_id is not None and user_id == excluir_user_id)
                    or (excluir_nombre and _norm(nombre) == _norm(excluir_nombre))
                )
                if activo_d not in ("FALSE", "0", "NO") and not es_solicitante:
                    hay_direccion = True
                    nombres_direccion.append(nombre)

            areas_raw = row[7] if len(row) > 7 else "[]"
            try:
                areas = json.loads(areas_raw) if areas_raw.startswith("[") else [a.strip() for a in areas_raw.split(",") if a.strip()]
            except (json.JSONDecodeError, TypeError):
                areas = [a.strip() for a in areas_raw.split(",") if a.strip()]

            if not nombre or not area_norm:
                continue
            if all(_norm(a) != area_norm for a in areas):
                continue

            # El solicitante no entra a su propia cadena de aprobacion.
            if excluir_user_id is not None and user_id == excluir_user_id:
                continue
            if excluir_nombre and _norm(nombre) == _norm(excluir_nombre):
                continue
            activo_raw = (row[12] if len(row) > 12 else "TRUE") or "TRUE"
            if str(activo_raw).strip().upper() in ("FALSE", "0", "NO"):
                continue

            niveles = [r for r in roles if r in (1, 2, 3) and r > nivel_minimo]
            if niveles:
                jefes.append({"nombre": nombre, "nivel": max(niveles), "user_id": user_id})

        # Una vez por persona (en su nivel mas alto), de menor a mayor nivel.
        por_persona: dict = {}
        for j in jefes:
            clave = j["user_id"] or _norm(j["nombre"])
            if clave not in por_persona or j["nivel"] > por_persona[clave]["nivel"]:
                por_persona[clave] = j
        cadena = sorted(por_persona.values(), key=lambda x: (x["nivel"], _norm(x["nombre"])))

        # Direccion: UN paso (lo firma cualquiera con el cargo), despues de los jefes.
        if hay_direccion:
            # Con el nombre real de quien(es) tienen el cargo: antes se guardaba
            # solo "Dirección" y la bandeja no podia decir quien la firma.
            # user_id 0: firma CUALQUIERA de ellos (el paso no es de una persona).
            nombre_dir = " / ".join(sorted(set(nombres_direccion), key=_norm)) or "Dirección"
            cadena.append({"nombre": nombre_dir, "nivel": NIVEL_DIRECCION, "user_id": 0})

        # Administrador: solo cuando NO hay Direccion. Con Direccion, su
        # aprobacion es la ultima y aplica el cambio al rol (antes el admin
        # solo pulsaba "registrar": un paso sin decision que demoraba todo).
        # Sin Direccion (o si el director es el solicitante) el admin cierra.
        if incluir_admin and not hay_direccion:
            cadena.append({"nombre": "Administrador", "nivel": 4, "user_id": 0})

        return cadena

    @staticmethod
    def _orden(sol: Solicitud) -> str:
        """Mas recientes primero. El id es aleatorio: se ordena por fecha."""
        return sol.creado_en or sol.fecha_solicitud or ""

    def _current_step_index(self, solicitud: Solicitud) -> int:
        """Posicion en la cadena = numero de aprobaciones ya registradas.

        Avanzar por POSICION (no por el valor del nivel) es lo que evita que
        la cadena se trabe cuando hay dos jefes del mismo nivel."""
        return sum(1 for h in solicitud.historial if h.get("accion") == "APROBADO")

    def _paso_actual(self, solicitud: Solicitud) -> Optional[dict]:
        """Paso de la cadena que debe actuar ahora (None si ya termino)."""
        idx = self._current_step_index(solicitud)
        if 0 <= idx < len(solicitud.cadena):
            return solicitud.cadena[idx]
        return None

    def _puede_actuar(self, solicitud: Solicitud, actor, suplencias: Optional[dict] = None) -> bool:
        """True si `actor` puede actuar en el paso actual (ver _como_actua)."""
        return self._como_actua(solicitud, actor, suplencias) is not None

    def _como_actua(self, solicitud: Solicitud, actor, suplencias: Optional[dict] = None) -> Optional[dict]:
        """None si `actor` no puede actuar ahora. Si puede, devuelve
        {"encargado_de": <nombre del titular>} cuando actua como ENCARGADO
        temporal, o {} cuando actua como titular del paso.

        Manda la posicion en la cadena, no el rol: el admin no se salta
        escalones. La conformidad del compañero (nivel 0) solo la da el.
        """
        if solicitud.estado != ESTADO_PENDIENTE:
            return None
        if int(solicitud.solicitante_id) == int(actor.id):
            return None

        paso = self._paso_actual(solicitud)
        if not paso:
            return None

        uid = int(paso.get("user_id") or 0)
        if uid:
            if uid == int(actor.id):
                return {}
            # Encargado temporal vigente de un JEFE (no de la conformidad).
            if paso.get("nivel") in (1, 2, 3):
                for s in (suplencias or {}).get(uid, []):
                    if int(s.get("suplente_id") or 0) == int(actor.id):
                        return {"encargado_de": paso.get("nombre") or s.get("titular_nombre", "")}
            return None
        return {} if self._actua_sin_uid(solicitud, paso, actor) else None

    def _actua_sin_uid(self, solicitud: Solicitud, paso: dict, actor) -> bool:
        """Pasos sin user_id: Administrador (nivel 4) o cadenas antiguas
        (se resuelven por nivel + area)."""
        nivel = paso.get("nivel")
        if nivel == NIVEL_ADMIN:
            return NIVEL_ADMIN in actor.roles
        if nivel == NIVEL_DIRECCION:
            return NIVEL_DIRECCION in (actor.roles or [])
        if nivel not in (actor.roles or []):
            return False
        areas_actor = {_norm(a) for a in (actor.areas or [])}
        return (
            _norm(solicitud.area_solicitante) in areas_actor
            or any(_norm(p.area) in areas_actor for p in solicitud.participantes)
        )

    def _dias_de(self, solicitud: Solicitud) -> list[date]:
        """Fechas reales de todos los cambios pedidos en la solicitud."""
        out: list[date] = []
        for p in solicitud.participantes:
            for c in p.cambios:
                try:
                    out.append(date(int(solicitud.anio), int(solicitud.mes), int(c.dia)))
                except (TypeError, ValueError):
                    continue
        return out

    def _fuera_de_plazo(self, solicitud: Solicitud) -> bool:
        """La solicitud debio validarse antes del dia del turno.

        Si el turno mas cercano ya llego (o paso), la solicitud no tiene valor.
        """
        dias = self._dias_de(solicitud)
        if not dias:
            return False
        return min(dias) <= _lima_hoy()

    async def _resincronizar_cadena(self, solicitud: Solicitud) -> bool:
        """Actualiza los pasos PENDIENTES de la cadena con los cargos actuales.

        La cadena se arma al crear la solicitud. Si despues el administrador
        revoca el cargo de un jefe (o lo desactiva, o asigna uno nuevo), la
        solicitud seguia esperando a quien ya no es jefe. Aqui se rearma solo
        lo que falta:
          - los pasos ya aprobados quedan tal cual (son historial);
          - la conformidad del compañero (nivel 0) pendiente se conserva;
          - los jefes pendientes se recalculan desde USUARIOS_OCR, sin bajar
            de nivel respecto a lo ya aprobado y sin repetir a quien ya aprobo;
          - el Administrador solo queda como ultimo paso si no hay Direccion
            (o si la solicitud ya no tiene otro paso pendiente).
        Devuelve True si la cadena cambio (y se guardo).
        """
        if solicitud.estado != ESTADO_PENDIENTE or not solicitud.cadena:
            return False
        idx = self._current_step_index(solicitud)
        hechos = list(solicitud.cadena[:idx])
        pendientes = list(solicitud.cadena[idx:])
        conformidad = [p for p in pendientes if p.get("nivel") == 0]

        solicitante = await self.user_service.get_user_by_id(int(solicitud.solicitante_id))
        nivel_sol = max([r for r in ((solicitante.roles if solicitante else None) or []) if r in (1, 2, 3)], default=0)
        # Conducto regular hacia arriba: no se vuelve a un nivel menor al ya aprobado.
        niveles_hechos = [int(p.get("nivel") or 0) for p in hechos if p.get("nivel") in (1, 2, 3)]
        nivel_minimo = max([nivel_sol] + [n - 1 for n in niveles_hechos])

        nueva = await self._build_cadena_aprobacion(
            solicitud.area_solicitante,
            excluir_user_id=int(solicitud.solicitante_id),
            excluir_nombre=(solicitud.solicitante_nombre or "").strip(),
            incluir_admin=True,
            nivel_minimo=nivel_minimo,
        )
        ya_estan = {int(p.get("user_id") or 0) for p in hechos + conformidad} - {0}
        nueva = [p for p in nueva if int(p.get("user_id") or 0) not in ya_estan]
        if any(p.get("nivel") == NIVEL_DIRECCION for p in hechos):
            nueva = [p for p in nueva if p.get("nivel") != NIVEL_DIRECCION]
        resto = conformidad + nueva
        # Nunca una cadena pendiente sin pasos: si Direccion ya aprobo con la
        # regla anterior (esperaba al Administrador), el admin la cierra.
        if not resto:
            resto = [{"nombre": "Administrador", "nivel": NIVEL_ADMIN, "user_id": 0}]

        # En Direccion cuenta tambien el nombre: si cambia quien tiene el cargo,
        # el paso pendiente se actualiza (y las antiguas "Dirección" toman el nombre).
        clave = lambda pasos: [(int(p.get("user_id") or 0), p.get("nivel"),  # noqa: E731
                                p.get("nombre") if p.get("nivel") == NIVEL_DIRECCION else "") for p in pasos]
        if clave(resto) == clave(pendientes):
            return False

        quitados = [p.get("nombre") for p in pendientes if clave([p])[0] not in clave(resto)]
        solicitud.cadena = hechos + resto
        solicitud.nivel_actual = resto[0]["nivel"] if resto else 4
        solicitud.actualizado_en = ahora_lima_iso()
        await self._update_solicitud(solicitud)
        logger.info(
            f"Solicitud {solicitud.id}: cadena actualizada con los cargos vigentes"
            + (f" (ya no estan: {', '.join(n for n in quitados if n)})" if quitados else "")
        )
        return True

    async def _refrescar_pendiente(self, solicitud: Solicitud) -> bool:
        """Al leer una solicitud pendiente: la cierra si vencio el plazo y, si
        sigue vigente, alinea su cadena con los cargos actuales. Devuelve True
        si quedo cerrada por plazo. Nunca lanza (no debe vaciar listados)."""
        if await self._expirar_si_corresponde(solicitud):
            return True
        try:
            await self._resincronizar_cadena(solicitud)
        except Exception as e:
            logger.warning(f"No se pudo actualizar la cadena de la solicitud {solicitud.id}: {e}")
        return False

    async def _expirar_si_corresponde(self, solicitud: Solicitud) -> bool:
        """Cierra por plazo una solicitud que ya no puede aplicarse.

        No hay scheduler: el vencimiento se evalua de forma perezosa cada vez
        que la solicitud se lee o se intenta actuar sobre ella.
        """
        if solicitud.estado != ESTADO_PENDIENTE or not self._fuera_de_plazo(solicitud):
            return False

        now = ahora_lima_iso()
        solicitud.estado = ESTADO_DESAPROBADO
        solicitud.historial.append({
            "accion": "DESAPROBADO",
            "aprobador_id": 0,
            "aprobador_nombre": "Sistema",
            "nivel": solicitud.nivel_actual,
            "fecha": now,
            "observaciones": (
                "FUERA DE PLAZO: la solicitud no fue validada antes del dia del turno"
            ),
        })
        solicitud.actualizado_en = now
        try:
            await self._update_solicitud(solicitud)
        except Exception as e:
            # El cierre por plazo es perezoso: si no se pudo guardar ahora se
            # reintenta en la proxima lectura. No debe vaciar los listados.
            logger.warning(f"No se pudo cerrar por plazo la solicitud {solicitud.id}: {e}")
        logger.info(f"Solicitud {solicitud.id} cerrada por plazo")
        return True

    async def _mes_finalizado(self, area: str, mes: int, anio: int = ANIO_LEGADO) -> bool:
        """True si el rol de esa area/mes ya esta FINALIZADO en ESTADOS.

        ESTADOS usa el nombre de la pestana como clave ('NOVIEMBRE',
        'ENERO 2027'), asi que cada anio queda separado."""
        try:
            rows = await self.sheets.get_range("ESTADOS")
        except Exception as e:
            logger.warning(f"No se pudo leer ESTADOS: {e}")
            return False

        hoja = _norm(_hoja_mes(mes, anio))
        objetivo = _norm(area)
        # Misma regla que el front: si la area esta repetida para el mes,
        # manda la ULTIMA fila (antes se tomaba la primera y el backend podia
        # contradecir lo que el panel mostraba).
        finalizado = False
        for row in rows[1:] if rows else []:
            if len(row) < 3:
                continue
            if _norm(row[0]) == hoja and _norm(row[1]) == objetivo:
                finalizado = str(row[2]).strip().upper() == "FINALIZADO"
        return finalizado

    async def _usuario_de_participante(self, participante: Participante):
        """Usuario ACTIVO del participante: por DNI (usuario de ingreso) y, si
        no hay coincidencia, por nombre exacto. None si no tiene acceso."""
        dni = (participante.dni or "").strip()
        if dni:
            u = await self.user_service.get_user_by_usuario(dni)
            if u and u.activo:
                return u
        nombre = _norm(participante.nombre)
        if not nombre:
            return None
        coincidencias = [u for u in await self.user_service.get_all_users(activo=True)
                         if _norm(u.nombre) == nombre]
        return coincidencias[0] if len(coincidencias) == 1 else None

    async def _turnos_bd(self) -> list[str]:
        """Textos de turno validos: columna A de la pestana BD (la fuente de
        verdad). Lista vacia si la hoja no responde (no se bloquea por eso)."""
        try:
            filas = await self.sheets.get_range("BD", "A:B")
        except Exception as e:
            logger.warning(f"No se pudo leer BD para validar turnos: {e}")
            return []
        return [str(f[0]).strip() for f in (filas or [])[1:] if f and str(f[0]).strip()]

    async def _validar_turnos_vigentes(self, data: SolicitudCreate) -> None:
        """El turno pedido debe existir en la hoja BD (misma lista con la que
        se validan las celdas del rol)."""
        nombres_bd = await self._turnos_bd()
        if not nombres_bd:
            return
        for participante in data.participantes:
            for cambio in participante.cambios:
                pedido = cambio.turno_nuevo_nombre or _nombre_turno(cambio.turno_nuevo)
                if not pedido:
                    continue  # dejar la celda sin turno
                if texto_vigente(pedido, nombres_bd) is None:
                    raise ValueError(
                        f"El turno '{pedido}' (dia {cambio.dia}) no esta en la lista de "
                        "turnos de la hoja BD. Elija un turno vigente."
                    )

    async def _validar_sin_duplicados(self, data: SolicitudCreate) -> None:
        """No se aceptan dos solicitudes PENDIENTES sobre la misma persona y el
        mismo dia: la segunda fallaba recien al aprobar ("el turno cambio")."""
        rows = await self.sheets.get_range(HOJA_SOLICITUDES)
        if not rows:
            return
        claves = {}
        for p in data.participantes:
            quien = norm_dni(p.dni) or _norm(p.nombre)
            for c in p.cambios:
                claves[(quien, int(c.dia))] = p.nombre
        for row in rows[1:]:
            sol = self._row_seguro(row)
            if (not sol or sol.estado != ESTADO_PENDIENTE
                    or int(sol.mes) != int(data.mes) or int(sol.anio) != int(data.anio)
                    or self._fuera_de_plazo(sol)):
                continue
            for p in sol.participantes:
                quien = norm_dni(p.dni) or _norm(p.nombre)
                for c in p.cambios:
                    nombre = claves.get((quien, int(c.dia)))
                    if nombre:
                        raise ValueError(
                            f"Ya hay una solicitud pendiente (#{sol.id}) para {nombre} el dia "
                            f"{c.dia}. Espere su resultado o pida que la cancelen."
                        )

    # ------------------------------------------------------------------
    # CRUD
    # ------------------------------------------------------------------

    @staticmethod
    def _id_desde_cliente(id_cliente: Optional[str]) -> Optional[str]:
        """'3f9a1c2e-....' -> '3f9a1c2e' (mismo formato que los ids aleatorios)."""
        limpio = "".join(c for c in (id_cliente or "") if c.isalnum()).lower()
        return limpio[:8] if len(limpio) >= 8 else None

    async def crear_solicitud(self, user_id: int, data: SolicitudCreate) -> Solicitud:
        """Crea una solicitud. Idempotente si el front manda `id_cliente`.

        Si el navegador corta por timeout pero el backend SI la guardo, el
        reenvio llega con la misma clave y se devuelve la existente en vez de
        crear un duplicado. El lock cubre el caso en que el reenvio llega
        mientras la primera peticion todavia se esta procesando.
        """
        solicitud_id = self._id_desde_cliente(data.id_cliente)
        if not solicitud_id:
            return await self._crear_solicitud(user_id, data, str(uuid.uuid4())[:8])

        # (Los locks no se borran: uno por solicitud creada es despreciable y
        # borrarlos abriria una carrera con peticiones que esperan.)
        lock = _LOCKS_CREACION.setdefault(solicitud_id, asyncio.Lock())
        async with lock:
            existente = await self.sheets.find_row(HOJA_SOLICITUDES, COL_ID, solicitud_id)
            if existente:
                previa = self._row_seguro(existente)
                if previa and previa.solicitante_id == user_id:
                    logger.info(f"Solicitud {solicitud_id} ya existia (reenvio): no se duplica")
                    return previa
                # Clave ya usada por otra persona: id nuevo al azar.
                solicitud_id = str(uuid.uuid4())[:8]
            return await self._crear_solicitud(user_id, data, solicitud_id)

    async def _crear_solicitud(
        self, user_id: int, data: SolicitudCreate, solicitud_id: str
    ) -> Solicitud:
        user = await self.user_service.get_user_by_id(user_id)
        if not user:
            raise ValueError("Usuario no encontrado")

        area = data.participantes[0].area if data.participantes else ""
        if not area:
            area = user.areas[0] if user.areas else ""
        if not area:
            raise ValueError(
                "No se pudo determinar el area del solicitante; contacta al administrador"
            )

        # Regla de plazo: el cambio se pide (y se valida) antes del dia del turno.
        hoy = _lima_hoy()
        for participante in data.participantes:
            for cambio in participante.cambios:
                try:
                    fecha_turno = date(int(data.anio), int(data.mes), int(cambio.dia))
                except (TypeError, ValueError):
                    raise ValueError(f"Dia invalido: {cambio.dia}/{data.mes}/{data.anio}")
                if fecha_turno <= hoy:
                    raise ValueError(
                        "El cambio debe solicitarse al menos 1 dia antes del turno; "
                        f"el dia {cambio.dia}/{data.mes}/{data.anio} ya no es valido"
                    )

        # El rol FINALIZADO (entregado) NO bloquea: la solicitud existe
        # justamente para cambiar un rol ya entregado. La unica restriccion
        # es la fecha (hoy y dias pasados no; validada arriba).
        hoja_real = _hoja_mes(data.mes, data.anio)

        if 4 in (user.roles or []):
            raise ValueError(
                "El administrador modifica el rol directamente desde el panel; "
                "no necesita registrar una solicitud."
            )
        # Solo lectura = SOLO visualizador / Direccion. La potestad "ver otras
        # areas" (6 junto al rol de la persona) no le quita pedir sus cambios.
        roles_u = user.roles or []
        if roles_u and all(r in (6, 7) for r in roles_u):
            raise ValueError("Un usuario de solo lectura no puede registrar solicitudes")

        await self._validar_sin_duplicados(data)
        await self._validar_turnos_vigentes(data)

        # Conducto regular: la solicitud sube SOBRE el nivel del solicitante.
        nivel_solicitante = max([r for r in (user.roles or []) if r in (1, 2, 3)], default=0)
        cadena = await self._build_cadena_aprobacion(
            area,
            excluir_user_id=user_id,
            excluir_nombre=(user.nombre or "").strip(),
            incluir_admin=True,
            nivel_minimo=nivel_solicitante,
        )

        # Intercambio: el compañero da su conformidad ANTES que los jefes.
        if len(data.participantes) > 1:
            companero = await self._usuario_de_participante(data.participantes[1])
            if not companero:
                raise ValueError(
                    f"{data.participantes[1].nombre} no tiene un usuario activo en el sistema y "
                    "no puede dar su conformidad al intercambio. Pida al administrador que le "
                    "de acceso."
                )
            if int(companero.id) == int(user_id):
                raise ValueError("No puedes hacer un intercambio contigo mismo")
            cadena = [{"nombre": companero.nombre, "nivel": 0, "user_id": int(companero.id),
                       "tipo": "conformidad"}] + [
                p for p in cadena if int(p.get("user_id") or 0) != int(companero.id)
            ]

        primer_nivel = cadena[0]["nivel"] if cadena else 4

        now = ahora_lima_iso()

        solicitud = Solicitud(
            id=solicitud_id,
            solicitante_id=user_id,
            solicitante_nombre=user.nombre,
            solicitante_grado=user.grado if hasattr(user, "grado") else "",
            fecha_solicitud=now,
            estado=ESTADO_PENDIENTE,
            nivel_actual=primer_nivel,
            area_solicitante=area,
            tipo_cambio=data.tipo_cambio,
            participantes=data.participantes,
            motivo=data.motivo,
            pormenores=data.pormenores,
            # La pestana se deriva de mes/anio (no se confia en la del navegador).
            hoja=hoja_real or data.hoja,
            mes=data.mes,
            anio=data.anio,
            cadena=cadena,
            historial=[],
            creado_en=now,
            actualizado_en=now,
        )

        row = self._solicitud_to_row(solicitud)
        # La hoja se crea sola si no existe (auto-reparable).
        await self.sheets.asegurar_hoja(HOJA_SOLICITUDES, SOLICITUDES_HEADER)
        await self.sheets.append_row(HOJA_SOLICITUDES, row)
        logger.info(f"Solicitud {solicitud_id} creada por {user.nombre}")
        return solicitud

    async def get_solicitud(self, solicitud_id: str) -> Optional[Solicitud]:
        """Get a single solicitud by ID."""
        row = await self.sheets.find_row(HOJA_SOLICITUDES, COL_ID, solicitud_id)
        if not row:
            return None
        solicitud = self._row_to_solicitud(row)
        await self._refrescar_pendiente(solicitud)
        return solicitud

    async def get_solicitudes_propias(self, user_id: int) -> list[Solicitud]:
        """Get solicitudes where the user is the requester."""
        rows = await self._leer_solicitudes()
        result = []
        for row in rows[1:] if rows else []:
            if len(row) <= COL_SOLICITANTE_ID:
                continue
            sol = self._row_seguro(row)
            if not sol or sol.solicitante_id != user_id:
                continue
            await self._refrescar_pendiente(sol)
            result.append(sol)
        result.sort(key=self._orden, reverse=True)
        return result

    async def get_bandeja(self, user_id: int) -> list[Solicitud]:
        """Solicitudes que este usuario debe resolver AHORA.

        La bandeja es "mi turno": solo el paso actual de la cadena. Sirve para
        jefes y para el admin (que recien ve la solicitud en el ultimo escalon,
        no antes). El solicitante nunca ve su propia solicitud aqui.
        """
        user = await self.user_service.get_user_by_id(user_id)
        if not user:
            # Ya paso la autenticacion: si no aparece, fallo la lectura de usuarios.
            raise RuntimeError("No se pudo leer la lista de usuarios. Intente de nuevo en unos segundos.")

        rows = await self._leer_solicitudes()
        suplencias = await self.suplencias.vigentes_por_titular()
        result = []

        for row in rows[1:] if rows else []:
            if len(row) <= COL_ESTADO:
                continue
            sol = self._row_seguro(row)

            if not sol or sol.estado != ESTADO_PENDIENTE:
                continue
            if sol.solicitante_id == user_id:
                continue
            if await self._refrescar_pendiente(sol):
                continue
            if self._puede_actuar(sol, user, suplencias):
                result.append(sol)

        result.sort(key=self._orden, reverse=True)
        return result

    async def _leer_solicitudes(self) -> list[list]:
        """Filas de la hoja de solicitudes. La hoja siempre tiene cabecera, asi
        que una lectura vacia es un fallo de Google: se lanza RuntimeError en vez
        de devolver [] (la bandeja decia "nada por resolver" y el jefe creia que
        no tenia pendientes)."""
        await self.sheets.asegurar_hoja(HOJA_SOLICITUDES, SOLICITUDES_HEADER)
        rows = await self.sheets.get_range(HOJA_SOLICITUDES)
        if not rows:
            raise RuntimeError("No se pudieron leer las solicitudes. Intente de nuevo en unos segundos.")
        return rows

    async def get_revisadas(self, user_id: int) -> list[Solicitud]:
        """Solicitudes en las que este usuario ya actuo (aprobo, rechazo o dio
        conformidad): el jefe ve que paso con lo que valido.

        Incluye ademas los intercambios donde es el COMPAÑERO aunque aun no haya
        respondido: si el solicitante cancela o vence el plazo, se entera."""
        rows = await self._leer_solicitudes()
        result = []
        for row in rows[1:] if rows else []:
            sol = self._row_seguro(row)
            if not sol or sol.solicitante_id == user_id:
                continue
            actuo = any(int(h.get("aprobador_id") or 0) == int(user_id)
                        and h.get("accion") in ("APROBADO", "DESAPROBADO") for h in sol.historial)
            companero = any(p.get("nivel") == 0 and int(p.get("user_id") or 0) == int(user_id)
                            for p in (sol.cadena or []))
            if actuo or companero:
                await self._refrescar_pendiente(sol)
                result.append(sol)
        result.sort(key=self._orden, reverse=True)
        return result[:100]

    async def conducto_regular(self) -> dict:
        """Arbol de jefaturas por area (administrador): el conducto regular REAL
        de cada area (misma logica que arma la cadena de las solicitudes) y
        las inconsistencias que lo traban o lo vuelven ambiguo.

        Fuente unica: USUARIOS_OCR (cargo + areas de cada jefe). Las areas
        oficiales son las del rol del mes actual (columna D).
        """
        from app.utils.hojas import hoja_actual
        rows = await self.sheets.get_range(HOJA_USUARIOS)
        if not rows:
            raise RuntimeError("No se pudo leer la lista de usuarios. Intente de nuevo.")
        try:
            filas_mes = await self.sheets.get_range(hoja_actual(), "D:D", ttl=120)
        except Exception:
            filas_mes = []
        oficiales: dict = {}
        for r in (filas_mes or [])[1:]:
            a = (r[0] if r else "").strip()
            if a and a.upper() != "SIN_SERVICIO":
                oficiales.setdefault(_norm(a), a)

        usuarios = []
        for row in rows[1:]:
            if len(row) < 8 or not (row[0] or "").strip().isdigit():
                continue
            roles = _parse_roles(row[6])
            areas_raw = row[7] if len(row) > 7 else "[]"
            try:
                areas = json.loads(areas_raw) if str(areas_raw).startswith("[") else [a.strip() for a in str(areas_raw).split(",") if a.strip()]
            except (json.JSONDecodeError, TypeError):
                areas = [a.strip() for a in str(areas_raw).split(",") if a.strip()]
            activo = str((row[12] if len(row) > 12 else "TRUE") or "TRUE").strip().upper() not in ("FALSE", "0", "NO")
            niveles = [r for r in roles if r in (1, 2, 3)]
            usuarios.append({
                "user_id": int(row[0]), "nombre": (row[1] or "").strip(), "usuario": (row[3] or "").strip(),
                "roles": roles, "nivel": max(niveles) if niveles else 0, "areas": [str(a).strip() for a in areas if str(a).strip()],
                "activo": activo, "direccion": NIVEL_DIRECCION in roles,
            })

        jefes = [u for u in usuarios if u["nivel"]]
        direccion = [u for u in usuarios if u["direccion"]]
        alertas_generales = []
        if not any(u["activo"] for u in direccion):
            alertas_generales.append({"tipo": "sin_direccion", "texto": "No hay ningún usuario activo con cargo Dirección: las solicitudes pasan de los jefes directo al Administrador."})

        # Areas: las del rol + las que figuran en la configuracion de algun jefe.
        nombres = dict(oficiales)
        for j in jefes:
            for a in j["areas"]:
                nombres.setdefault(_norm(a), a)

        areas_out = []
        for clave in sorted(nombres, key=lambda k: nombres[k]):
            area = nombres[clave]
            por_nivel = {1: [], 2: [], 3: []}
            for j in jefes:
                if any(_norm(a) == clave for a in j["areas"]):
                    por_nivel[j["nivel"]].append({"user_id": j["user_id"], "nombre": j["nombre"], "activo": j["activo"]})
            alertas = []
            if clave not in oficiales:
                alertas.append({"tipo": "area_no_en_rol", "texto": "Esta área no figura en el rol del mes: puede estar mal escrita o ya no existir."})
            activos = {n: [x for x in v if x["activo"]] for n, v in por_nivel.items()}
            if not any(activos.values()):
                alertas.append({"tipo": "sin_jefes", "texto": "Sin jefes activos: las solicitudes van directo a Dirección/Administrador."})
            for n, v in activos.items():
                if len(v) > 1:
                    alertas.append({"tipo": "varios_mismo_nivel", "nivel": n,
                                    "texto": f"Hay {len(v)} personas con cargo {CARGOS_NIVEL[n]}: cada una debe firmar, una tras otra."})
            for n, v in por_nivel.items():
                for x in v:
                    if not x["activo"]:
                        alertas.append({"tipo": "jefe_inactivo", "nivel": n, "user_id": x["user_id"],
                                        "texto": f"{x['nombre']} está desactivado pero conserva el cargo en esta área."})
            try:
                cadena = await self._build_cadena_aprobacion(area, incluir_admin=True)
            except RuntimeError:
                cadena = []
            areas_out.append({"area": area, "en_rol": clave in oficiales, "jefes": por_nivel,
                              "conducto": cadena, "alertas": alertas})

        alertas_usuarios = []
        for j in jefes:
            if not j["areas"]:
                alertas_usuarios.append({"tipo": "jefe_sin_areas", "user_id": j["user_id"],
                                         "texto": f"{j['nombre']} tiene cargo de {CARGOS_NIVEL[j['nivel']]} pero ninguna área asignada."})
            elif not j["activo"]:
                alertas_usuarios.append({"tipo": "jefe_inactivo", "user_id": j["user_id"],
                                         "texto": f"{j['nombre']} está desactivado y conserva el cargo de {CARGOS_NIVEL[j['nivel']]}."})

        return {
            "areas": areas_out,
            "direccion": [{"user_id": u["user_id"], "nombre": u["nombre"], "activo": u["activo"]} for u in direccion],
            "usuarios": [{k: u[k] for k in ("user_id", "nombre", "usuario", "roles", "nivel", "areas", "activo")} for u in usuarios],
            "alertas_generales": alertas_generales,
            "alertas_usuarios": alertas_usuarios,
        }

    async def get_todas(self, limite: int = 500) -> list[Solicitud]:
        """Todas las solicitudes registradas, solo lectura (administrador):
        para ver quien usa el sistema y en que paso esta cada una."""
        rows = await self.sheets.get_range(HOJA_SOLICITUDES)
        result = []
        for row in rows[1:] if rows else []:
            sol = self._row_seguro(row)
            if not sol:
                continue
            await self._refrescar_pendiente(sol)
            result.append(sol)
        result.sort(key=self._orden, reverse=True)
        return result[:limite]

    async def get_estadisticas(self, user_id: int) -> SolicitudStats:
        """Count solicitudes by status for the current user."""
        rows = await self.sheets.get_range(HOJA_SOLICITUDES)
        pendientes = aprobadas = desaprobadas = canceladas = 0

        for row in rows[1:] if rows else []:
            if len(row) <= COL_SOLICITANTE_ID:
                continue
            sol = self._row_seguro(row)
            if not sol or sol.solicitante_id != user_id:
                continue
            if sol.estado == ESTADO_PENDIENTE:
                pendientes += 1
            elif sol.estado == ESTADO_APROBADO:
                aprobadas += 1
            elif sol.estado == ESTADO_DESAPROBADO:
                desaprobadas += 1
            elif sol.estado == ESTADO_CANCELADO:
                canceladas += 1

        return SolicitudStats(
            total_solicitudes=pendientes + aprobadas + desaprobadas + canceladas,
            pendientes=pendientes,
            aprobadas=aprobadas,
            desaprobadas=desaprobadas,
            canceladas=canceladas,
        )

    # ------------------------------------------------------------------
    # Actions
    # ------------------------------------------------------------------

    async def _firmar(self, solicitud: Solicitud, entrada: dict, firmante, password: Optional[str],
                      contexto: Optional[dict]) -> None:
        """Valida la contraseña si el paso la exige y agrega la firma a `entrada`."""
        nivel = entrada.get("nivel")
        metodo = "sesion"
        if nivel in NIVELES_CON_CLAVE:
            await self.auth.verificar_clave_firma(firmante, password or "")
            metodo = "contraseña"
        ctx = contexto or {}
        firmar_entrada(solicitud, entrada, firmante, metodo, ctx.get("ip", ""), ctx.get("agente", ""))

    async def verificar_firmas(self, solicitud_id: str) -> Optional[dict]:
        solicitud = await self.get_solicitud(solicitud_id)
        return verificar_firmas(solicitud) if solicitud else None

    async def aprobar_solicitud(
        self, solicitud_id: str, aprobador_id: int, data: SolicitudApprove,
        contexto: Optional[dict] = None,
    ) -> Solicitud:
        """Approve a solicitud at the current level."""
        solicitud = await self.get_solicitud(solicitud_id)
        if not solicitud:
            raise ValueError("Solicitud no encontrada")
        if solicitud.estado != ESTADO_PENDIENTE:
            if self._fuera_de_plazo(solicitud):
                raise ValueError("La solicitud esta fuera de plazo y fue cerrada")
            raise ValueError(f"La solicitud ya fue procesada (estado: {solicitud.estado})")

        aprobador = await self.user_service.get_user_by_id(aprobador_id)
        if not aprobador:
            raise ValueError("Aprobador no encontrado")

        # Conflicto de interes: nadie aprueba su propia solicitud.
        if int(aprobador_id) == int(solicitud.solicitante_id):
            raise PermissionError("No puedes aprobar tu propia solicitud de cambio de turno")

        # Solo actua quien ocupa el paso ACTUAL de la cadena (o su encargado
        # temporal vigente). El admin no se salta escalones.
        como = self._como_actua(solicitud, aprobador, await self.suplencias.vigentes_por_titular())
        if como is None:
            raise PermissionError("No es tu turno para aprobar esta solicitud")

        # Quien decide (jefes, Direccion, Administrador) deja los pormenores de
        # su aprobacion, igual que al denegar. La conformidad del compañero no.
        nivel_paso = (self._paso_actual(solicitud) or {}).get("nivel", solicitud.nivel_actual)
        if nivel_paso != 0 and len((data.observaciones or "").strip()) < 3:
            raise ValueError("Escriba los pormenores de su aprobación (mínimo 3 caracteres).")

        now = ahora_lima_iso()

        # Record in historial
        historial_entry = {
            "accion": "APROBADO",
            "aprobador_id": aprobador_id,
            "aprobador_nombre": aprobador.nombre,
            "nivel": (self._paso_actual(solicitud) or {}).get("nivel", solicitud.nivel_actual),
            "fecha": now,
            "observaciones": data.observaciones or "",
        }
        if como.get("encargado_de"):
            historial_entry["encargado_de"] = como["encargado_de"]
        if historial_entry["nivel"] == NIVEL_ADMIN:
            historial_entry["registro"] = True  # la oficina registra, no decide
        await self._firmar(solicitud, historial_entry, aprobador, data.password, contexto)
        solicitud.historial.append(historial_entry)

        # Avanzar por POSICION en la cadena (no por valor de nivel): si hay
        # dos jefes del mismo nivel, el siguiente paso es el que sigue en la
        # lista, no otro paso del mismo nivel. Evita que la cadena se trabe.
        pasos_aprobados = self._current_step_index(solicitud)
        if pasos_aprobados < len(solicitud.cadena):
            solicitud.nivel_actual = solicitud.cadena[pasos_aprobados]["nivel"]
        else:
            # Ultimo nivel: aplicar los cambios al rol real ANTES de marcar
            # APROBADO. Si algo falla, la solicitud queda PENDIENTE y se puede
            # reintentar (nunca se pierde el cambio en silencio).
            errores = await self._aplicar_cambios(solicitud, aprobador.nombre)
            if errores:
                raise ValueError(
                    "No se pudieron aplicar los cambios al rol: " + "; ".join(errores)
                    + ". La solicitud sigue pendiente: si el turno ya cambio, deniéguela indicando el motivo."
                )
            solicitud.estado = ESTADO_APROBADO

        solicitud.actualizado_en = now
        await self._update_solicitud(solicitud)
        logger.info(
            f"Solicitud {solicitud_id} aprobada nivel {historial_entry['nivel']} "
            f"por {aprobador.nombre}"
        )
        return solicitud

    async def rechazar_solicitud(
        self, solicitud_id: str, aprobador_id: int, data: SolicitudReject,
        contexto: Optional[dict] = None,
    ) -> Solicitud:
        """Reject a solicitud at the current level."""
        solicitud = await self.get_solicitud(solicitud_id)
        if not solicitud:
            raise ValueError("Solicitud no encontrada")
        if solicitud.estado != ESTADO_PENDIENTE:
            if self._fuera_de_plazo(solicitud):
                raise ValueError("La solicitud esta fuera de plazo y fue cerrada")
            raise ValueError(f"La solicitud ya fue procesada (estado: {solicitud.estado})")

        aprobador = await self.user_service.get_user_by_id(aprobador_id)
        if not aprobador:
            raise ValueError("Aprobador no encontrado")

        # Mismo criterio que aprobar: solo el paso actual de la cadena.
        if int(aprobador_id) == int(solicitud.solicitante_id):
            raise PermissionError("No puedes rechazar tu propia solicitud de cambio de turno")
        como = self._como_actua(solicitud, aprobador, await self.suplencias.vigentes_por_titular())
        if como is None:
            raise PermissionError("No es tu turno para rechazar esta solicitud")

        now = ahora_lima_iso()

        historial_entry = {
            "accion": "DESAPROBADO",
            "aprobador_id": aprobador_id,
            "aprobador_nombre": aprobador.nombre,
            "nivel": (self._paso_actual(solicitud) or {}).get("nivel", solicitud.nivel_actual),
            "fecha": now,
            "observaciones": data.motivo_rechazo,
        }
        if como.get("encargado_de"):
            historial_entry["encargado_de"] = como["encargado_de"]
        if historial_entry["nivel"] == NIVEL_ADMIN:
            # La oficina no decide: solo devuelve por un problema tecnico.
            historial_entry["devolucion_tecnica"] = True
        await self._firmar(solicitud, historial_entry, aprobador, data.password, contexto)
        solicitud.historial.append(historial_entry)
        solicitud.estado = ESTADO_DESAPROBADO
        solicitud.actualizado_en = now

        await self._update_solicitud(solicitud)
        logger.info(
            f"Solicitud {solicitud_id} rechazada nivel {historial_entry['nivel']} "
            f"por {aprobador.nombre}"
        )
        return solicitud

    async def cancelar_solicitud(
        self, solicitud_id: str, solicitante_id: int, data: SolicitudCancel
    ) -> Solicitud:
        """Cancel a solicitud (only by the requester, only if pending)."""
        solicitud = await self.get_solicitud(solicitud_id)
        if not solicitud:
            raise ValueError("Solicitud no encontrada")
        if solicitud.solicitante_id != solicitante_id:
            raise PermissionError("Solo el solicitante puede cancelar la solicitud")
        if solicitud.estado != ESTADO_PENDIENTE:
            raise ValueError(f"La solicitud no se puede cancelar (estado: {solicitud.estado})")

        now = ahora_lima_iso()

        historial_entry = {
            "accion": "CANCELADO",
            "aprobador_id": solicitante_id,
            "aprobador_nombre": solicitud.solicitante_nombre,
            "nivel": solicitud.nivel_actual,
            "fecha": now,
            "observaciones": data.motivo or "",
        }
        solicitud.historial.append(historial_entry)
        solicitud.estado = ESTADO_CANCELADO
        solicitud.actualizado_en = now

        await self._update_solicitud(solicitud)
        logger.info(f"Solicitud {solicitud_id} cancelada por {solicitud.solicitante_nombre}")
        return solicitud

    # ------------------------------------------------------------------
    # Apply changes to role sheet
    # ------------------------------------------------------------------

    @staticmethod
    def _ubicar_fila(filas: list[list], participante: Participante) -> Optional[int]:
        """Fila (1-based) del participante en la hoja del mes.

        Se identifica por DNI (o por nombre si no hay DNI). La `fila` guardada
        en la solicitud solo se usa si TODAVIA corresponde a esa persona: si
        alguien inserto, borro u ordeno filas, se busca de nuevo en vez de
        escribir el turno en otra persona.
        """
        dni = (participante.dni or "").strip()
        nombre = _norm(participante.nombre)

        def coincide(row: list) -> bool:
            row_dni = (row[0] if len(row) > 0 else "").strip()
            row_nombre = _norm(row[2] if len(row) > 2 else "")
            if dni and row_dni:
                return mismo_dni(row_dni, dni) and (not nombre or not row_nombre or row_nombre == nombre)
            return bool(nombre) and row_nombre == nombre

        f = participante.fila or 0
        if 2 <= f <= len(filas) and coincide(filas[f - 1]):
            return f

        candidatos = [i + 1 for i, row in enumerate(filas) if i > 0 and coincide(row)]
        if len(candidatos) == 1:
            return candidatos[0]
        if not candidatos and dni:
            # DNI distinto o vacio en la hoja: ultimo intento solo por nombre.
            por_nombre = [i + 1 for i, row in enumerate(filas)
                          if i > 0 and nombre and _norm(row[2] if len(row) > 2 else "") == nombre]
            if len(por_nombre) == 1:
                return por_nombre[0]
        return None

    async def _aplicar_cambios(self, solicitud: Solicitud, aprobador_nombre: str = "") -> list[str]:
        """Escribe los cambios aprobados en la HOJA DEL MES real (la misma que
        usa el panel) via Apps Script `guardarCelda`, con el NOMBRE del turno.

        1. Ubica a cada participante por DNI/nombre (no confia en la fila).
        2. Verifica que el turno actual de la hoja siga siendo el que se pidio
           cambiar (si alguien lo modifico despues, NO se pisa).
        3. Solo si TODO cuadra, escribe. Si ya estaba aplicado (reintento),
           no vuelve a escribir esa celda.

        Devuelve la lista de errores (vacia si todo se aplico). El llamador
        NO debe marcar la solicitud como APROBADA si hay errores."""
        hoja = _hoja_mes(solicitud.mes, solicitud.anio) or solicitud.hoja
        if not hoja:
            return ["La solicitud no tiene mes/anio para ubicar la hoja del rol"]

        # Rol FINALIZADO: se aplica igual (es el caso normal de una solicitud).

        # Lectura fresca (sin cache): vamos a escribir sobre esta hoja.
        invalidar = getattr(self.sheets, "invalidate_sheet", None)
        if invalidar:
            invalidar(hoja)
        filas = await self.sheets.get_range(hoja, "A:AJ")
        nombres_bd = await self._turnos_bd()
        if not filas:
            return [f"No se encontro la hoja {hoja}"]

        errores: list[str] = []
        escrituras: list[tuple] = []
        for participante in solicitud.participantes:
            fila = self._ubicar_fila(filas, participante)
            if not fila:
                errores.append(f"{participante.nombre}: no se encontro en la hoja {hoja}")
                continue
            row = filas[fila - 1]
            for cambio in participante.cambios:
                idx = 4 + cambio.dia  # dia 1 -> columna F (indice 5)
                en_hoja = (row[idx] if len(row) > idx else "").strip()
                nuevo = cambio.turno_nuevo_nombre or _nombre_turno(cambio.turno_nuevo)
                # Se escribe el texto EXACTO de BD (la celda se valida contra esa
                # lista): 'Mañana' o un alias antiguo quedan como en la hoja.
                if nuevo and nombres_bd:
                    nuevo = texto_vigente(nuevo, nombres_bd) or nuevo
                if _mismo_turno(en_hoja, nuevo):
                    continue  # ya aplicado (p. ej. reintento tras un fallo)
                if cambio.turno_actual_nombre is not None:
                    # Solicitud nueva: se compara con el texto EXACTO que tenia
                    # la celda al pedir el cambio (sirve para cualquier texto).
                    esperado = cambio.turno_actual_nombre.strip()
                    verificable = True
                else:
                    # Solicitud antigua: solo se tiene el codigo.
                    codigo_actual = (cambio.turno_actual or "").strip().upper()
                    esperado = _nombre_turno(cambio.turno_actual)
                    verificable = codigo_actual in _TURNO_NOMBRE or codigo_actual in _SIN_TURNO
                    # El front antiguo mandaba "sin turno" cuando la celda tenia
                    # un texto que no reconocia: eso no se puede verificar.
                    if (codigo_actual in _SIN_TURNO and en_hoja
                            and _norm(en_hoja) not in _NOMBRES_CONOCIDOS):
                        verificable = False
                if verificable and not _mismo_turno(en_hoja, esperado):
                    errores.append(
                        f"{participante.nombre} dia {cambio.dia}: el turno cambio desde que se "
                        f"pidio (ahora '{en_hoja or 'SIN TURNO'}', se esperaba "
                        f"'{esperado or 'SIN TURNO'}'). Rechace y pida una nueva solicitud."
                    )
                    continue
                escrituras.append((participante, cambio.dia, fila, nuevo, en_hoja))

        if errores:
            return errores

        # En el historial CAMBIOS figura quien aprobo y la solicitud.
        responsable = f"{aprobador_nombre or 'APROBACION'} (solicitud #{solicitud.id})"
        # Cada celda es distinta: se escriben EN PARALELO (antes, en serie, un
        # intercambio de 3 dias eran 12 llamadas a Apps Script, ~25 s). El
        # tope evita saturar el limite de ejecuciones simultaneas de Apps Script.
        tope = asyncio.Semaphore(MAX_ESCRITURAS_PARALELAS)

        async def escribir(participante, dia, fila, turno, anterior) -> Optional[str]:
            columna = _col_letter(5 + dia)  # dia 1 -> columna F
            async with tope:
                try:
                    result = await self.sheets.guardar_celda(
                        hoja, fila, columna, turno,
                        responsable=responsable,
                        area=participante.area,
                        origen="solicitudAprobada",
                    )
                    if isinstance(result, dict) and result.get("error"):
                        return f"{participante.nombre} dia {dia}: {result['error']}"
                    logger.info(
                        f"Cambio aplicado: {participante.nombre} dia {dia} "
                        f"({hoja}!{columna}{fila}) -> {turno}"
                    )
                except Exception as e:
                    return f"{participante.nombre} dia {dia}: {e}"
                # Marca de "celda modificada por solicitud" (punto en el rol).
                # Es informativa: si falla, el cambio ya quedo aplicado.
                try:
                    await self.sheets._apps_script_action("registrarCeldaModificada", {
                        "hoja": hoja, "fila": fila, "dia": dia,
                        "valorAnterior": anterior, "valorNuevo": turno,
                        "responsable": responsable, "tipo": "solicitud",
                    })
                except Exception as e:
                    logger.warning(f"No se pudo marcar la celda modificada ({hoja} fila {fila} dia {dia}): {e}")
            return None

        resultados = await asyncio.gather(*(escribir(*e) for e in escrituras))
        errores.extend(r for r in resultados if r)
        return errores

    # ------------------------------------------------------------------
    # Sheet persistence helpers
    # ------------------------------------------------------------------

    async def _update_solicitud(self, solicitud: Solicitud) -> None:
        """Actualiza la fila de la solicitud en UNA sola escritura (G:S).

        Antes eran 5 llamadas separadas al Apps Script: lento y, si fallaba a
        la mitad, quedaba el estado nuevo con el historial viejo."""
        row_index = await self.sheets.find_row_index(HOJA_SOLICITUDES, COL_ID, solicitud.id)
        if not row_index:
            # Antes se ignoraba: la API respondia OK y el cambio no quedaba
            # guardado. Ahora el error llega al usuario para que reintente.
            logger.error(f"No se encontró solicitud {solicitud.id} para actualizar")
            raise RuntimeError(
                "No se pudo guardar el cambio de la solicitud (no se encontro su fila). "
                "Intente nuevamente."
            )
        valores = self._solicitud_to_row(solicitud)[COL_ESTADO:COL_ACTUALIZADO_EN + 1]
        await self.sheets.update_range(HOJA_SOLICITUDES, f"G{row_index}:S{row_index}", [valores])

    def _solicitud_to_row(self, s: Solicitud) -> list:
        """Convert a Solicitud to a flat list for the sheet row."""
        return [
            s.id,                                     # A
            str(s.solicitante_id),                    # B
            s.solicitante_nombre,                     # C
            s.solicitante_grado,                      # D
            s.area_solicitante,                       # E
            s.fecha_solicitud,                        # F
            s.estado,                                 # G
            str(s.nivel_actual),                      # H
            s.tipo_cambio,                            # I
            json.dumps([p.model_dump() for p in s.participantes], ensure_ascii=False),  # J
            s.motivo,                                 # K
            s.pormenores,                             # L
            s.hoja,                                   # M
            str(s.mes),                               # N
            str(s.anio),                              # O
            json.dumps(s.cadena, ensure_ascii=False), # P
            json.dumps(s.historial, ensure_ascii=False),  # Q
            s.creado_en,                              # R
            s.actualizado_en,                         # S
            "",                                       # T (solicitante_dni — not available from User model directly)
        ]

    def _row_seguro(self, row: list) -> Optional[Solicitud]:
        """Como _row_to_solicitud, pero una fila danada no tumba el listado.

        Antes, UNA fila con datos invalidos lanzaba excepcion y el endpoint
        devolvia la lista vacia: el usuario creia que no tenia solicitudes."""
        try:
            return self._row_to_solicitud(row)
        except Exception as e:
            logger.warning(f"Fila de SOLICITUDES ignorada ({row[0] if row else '?'}): {e}")
            return None

    def _row_to_solicitud(self, row: list) -> Solicitud:
        """Convert a flat sheet row to a Solicitud model."""
        def safe(idx: int, default="") -> str:
            return row[idx] if len(row) > idx else default

        def safe_json(idx: int, default=None):
            raw = safe(idx, "[]")
            if not raw:
                return default if default is not None else []
            try:
                return json.loads(raw)
            except (json.JSONDecodeError, TypeError):
                return default if default is not None else []

        participantes_data = safe_json(COL_PARTICIPANTES, [])
        participantes = []
        for p in participantes_data:
            if isinstance(p, dict):
                cambios_raw = p.get("cambios", [])
                cambios = [ParticipanteCambio(**c) if isinstance(c, dict) else c for c in cambios_raw]
                participantes.append(Participante(
                    nombre=p.get("nombre", ""),
                    grado=p.get("grado", "") or "",
                    dni=p.get("dni", ""),
                    area=p.get("area", ""),
                    fila=p.get("fila", 0),
                    cambios=cambios,
                ))

        return Solicitud(
            id=safe(COL_ID, ""),
            solicitante_id=int(safe(COL_SOLICITANTE_ID, "0")) if safe(COL_SOLICITANTE_ID, "0").isdigit() else 0,
            solicitante_nombre=safe(COL_SOLICITANTE_NOMBRE, ""),
            solicitante_grado=safe(COL_SOLICITANTE_GRADO, ""),
            fecha_solicitud=safe(COL_FECHA_SOLICITUD, ""),
            estado=safe(COL_ESTADO, ESTADO_PENDIENTE),
            nivel_actual=int(safe(COL_NIVEL_ACTUAL, "4")) if safe(COL_NIVEL_ACTUAL, "4").isdigit() else 4,
            area_solicitante=safe(COL_AREA_SOLICITANTE, ""),
            tipo_cambio=safe(COL_TIPO_CAMBIO, ""),
            participantes=participantes,
            motivo=safe(COL_MOTIVO, ""),
            pormenores=safe(COL_PORMENORES, ""),
            hoja=safe(COL_HOJA, ""),
            mes=int(safe(COL_MES, "0")) if safe(COL_MES, "0").isdigit() else 0,
            anio=int(safe(COL_ANIO, "0")) if safe(COL_ANIO, "0").isdigit() else 0,
            cadena=safe_json(COL_CADENA, []),
            historial=safe_json(COL_HISTORIAL, []),
            creado_en=safe(COL_CREADO_EN, ""),
            actualizado_en=safe(COL_ACTUALIZADO_EN, ""),
        )
