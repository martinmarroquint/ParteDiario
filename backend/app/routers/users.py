from fastapi import APIRouter, Depends, HTTPException, status, Query
from pydantic import BaseModel
from typing import Optional, List
import logging

from app.models.user import User, UserCreate, UserUpdate, UserListResponse
from app.models.auth import TempPasswordResponse, MessageResponse
from app.services.user_service import UserService
from app.services.auth_service import AuthService
from app.services.sheets_service import GoogleSheetsService
from app.middleware.auth import get_current_user, require_admin
from app.services.personal_service import PersonalService
from app.services import auditoria

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/users", tags=["Usuarios"])

sheets_service = GoogleSheetsService()
user_service = UserService(sheets_service)
auth_service = AuthService(sheets_service)
personal_service = PersonalService(sheets_service)


async def _quien(user_id: int) -> str:
    """Nombre legible para la auditoria (cae al id si no se puede leer)."""
    try:
        u = await user_service.get_user_by_id(user_id)
        return f"{u.nombre} ({u.usuario})" if u else f"Usuario #{user_id}"
    except Exception:
        return f"Usuario #{user_id}"


# ============================================
# MODELS
# ============================================

class PersonalItem(BaseModel):
    id: str
    fila: int
    dni: str
    grado: str
    nombre: str
    area: str
    es_medico: bool
    estado: str = "ACTIVO"


class PersonalListResponse(BaseModel):
    personal: List[PersonalItem]
    total: int
    inicializado: bool = False
    origen: str = ""


class PasswordResetIn(BaseModel):
    password: Optional[str] = None


# ============================================
# PERSONAL ENDPOINT (padron PERSONAL; si aun no existe, el mes actual)
# ============================================

@router.get("/personal", response_model=PersonalListResponse)
async def get_personal(
    current_user: User = Depends(require_admin)
):
    """Directorio de personal para el panel de usuarios (admin only).

    Antes leia la hoja OCR (una copia vieja de JULIO): el personal nuevo no
    aparecia y no se le podia crear usuario. Ahora sale del padron PERSONAL.
    """
    data = await personal_service.listar()
    personal = [PersonalItem(**{k: p[k] for k in PersonalItem.model_fields}) for p in data["personal"]]
    return PersonalListResponse(personal=personal, total=len(personal),
                                inicializado=data["inicializado"], origen=data["origen"])


@router.get("", response_model=UserListResponse)
async def get_users(
    activo: Optional[bool] = Query(None, description="Filter by active status"),
    current_user: User = Depends(require_admin)
):
    """Get all users (admin only)."""
    users = await user_service.get_all_users(activo=activo)
    # Remove sensitive fields from response
    for user in users:
        user.__dict__.pop('password', None)
        user.__dict__.pop('salt', None)
    return UserListResponse(users=users, total=len(users))


@router.get("/me", response_model=User)
async def get_current_user_profile(current_user: User = Depends(get_current_user)):
    """Get current user's profile."""
    user_dict = current_user.__dict__.copy()
    user_dict.pop('password', None)
    user_dict.pop('salt', None)
    return User(**user_dict)


@router.get("/{user_id}", response_model=User)
async def get_user(
    user_id: int,
    current_user: User = Depends(require_admin)
):
    """Get user by ID (admin only)."""
    user = await user_service.get_user_by_id(user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    user_dict = user.__dict__.copy()
    user_dict.pop('password', None)
    user_dict.pop('salt', None)
    return User(**user_dict)


@router.post("", response_model=User, status_code=status.HTTP_201_CREATED)
async def create_user(
    data: UserCreate,
    current_user: User = Depends(require_admin)
):
    """Create a new user (admin only)."""
    try:
        user = await user_service.create_user(data)
        auditoria.registrar(current_user, "Usuarios", "Creó usuario", f"{user.nombre} ({user.usuario})",
                            f"Rol: {auditoria.roles_texto(user.roles)}; Áreas: {', '.join(user.areas) or '(ninguna)'}"
                            + (f"; Áreas de consulta: {', '.join(user.areas_consulta)}" if user.areas_consulta else ""))
        user_dict = user.__dict__.copy()
        user_dict.pop('password', None)
        user_dict.pop('salt', None)
        return User(**user_dict)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        logger.error(f"Error de sheets creando usuario: {e}")
        raise HTTPException(status_code=502, detail="Error al guardar en el servidor. Intente nuevamente.")
    except Exception as e:
        logger.error(f"Error inesperado creando usuario: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="Error interno del servidor")


@router.put("/{user_id}", response_model=User)
async def update_user(
    user_id: int,
    data: UserUpdate,
    current_user: User = Depends(require_admin)
):
    """Update a user (admin only)."""
    try:
        antes = await user_service.get_user_by_id(user_id)
        user = await user_service.update_user(user_id, data)
        cambios = data.model_dump(exclude_unset=True)
        if "roles" in cambios:
            cambios["roles"] = auditoria.roles_texto(cambios["roles"])
        previo = {**(antes.__dict__ if antes else {}), "roles": auditoria.roles_texto(antes.roles) if antes else ""}
        auditoria.registrar(current_user, "Usuarios", "Editó usuario", f"{user.nombre} ({user.usuario})",
                            auditoria.diferencias(previo, cambios, {
                                "nombre": "Nombre", "roles": "Rol", "areas": "Áreas", "areas_consulta": "Áreas de consulta",
                                "activo": "Activo", "correo": "Correo", "grado": "Grado", "dni": "DNI"}))
        user_dict = user.__dict__.copy()
        user_dict.pop('password', None)
        user_dict.pop('salt', None)
        return User(**user_dict)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        logger.error(f"Error de sheets actualizando usuario: {e}")
        raise HTTPException(status_code=502, detail="Error al guardar en el servidor. Intente nuevamente.")
    except Exception as e:
        logger.error(f"Error inesperado actualizando usuario {user_id}: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="Error interno del servidor")


@router.delete("/{user_id}", response_model=MessageResponse)
async def delete_user(
    user_id: int,
    current_user: User = Depends(require_admin)
):
    """Deactivate a user (admin only)."""
    result = await user_service.delete_user(user_id)
    if not result:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    auditoria.registrar(current_user, "Usuarios", "Desactivó usuario", await _quien(user_id))
    return MessageResponse(message="Usuario desactivado correctamente")


@router.patch("/{user_id}/toggle")
async def toggle_user(
    user_id: int,
    current_user: User = Depends(require_admin)
):
    """Toggle user active status (admin only)."""
    result = await user_service.toggle_user_active(user_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    auditoria.registrar(current_user, "Usuarios", "Activó usuario" if result else "Desactivó usuario", await _quien(user_id))
    return {"user_id": user_id, "activo": result}


@router.post("/{user_id}/reset-password", response_model=TempPasswordResponse)
async def reset_user_password(
    user_id: int,
    payload: PasswordResetIn = PasswordResetIn(),
    current_user: User = Depends(require_admin),
):
    """Reset user password (admin only).

    Si el admin envía 'password', se usa esa (ej. DNI).
    Si no, se genera una temporal aleatoria (legacy).
    """
    try:
        pwd = payload.password.strip() if payload.password else None
        if pwd and len(pwd) < 6:
            raise HTTPException(
                status_code=400,
                detail="La contraseña debe tener al menos 6 caracteres",
            )
        result = await auth_service.reset_password_admin(user_id, pwd)
        # Nunca la contraseña: solo que se restablecio.
        auditoria.registrar(current_user, "Usuarios", "Restableció contraseña", await _quien(user_id),
                            "Con la contraseña indicada por el administrador" if pwd else "Con contraseña temporal")
        return TempPasswordResponse(**result)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))