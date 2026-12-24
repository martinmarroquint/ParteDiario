from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Optional

from app.models.role import (
    RolServicioResponse, RolSyncRequest, RolFinalizarRequest,
    RolCeldaRequest
)
from app.services.role_service import RoleService
from app.services.area_service import AreaService
from app.services.sheets_service import GoogleSheetsService
from app.middleware.auth import get_current_user, require_jefe_or_admin
from app.models.user import User
from app.services import auditoria
from app.utils.turnos import catalogo as catalogo_turnos, turnos_desde_bd
from app.utils.hojas import nombre_hoja, parse_hoja
from app.services.borrador_rol import generar_borrador, _norm as _norm_area

router = APIRouter(prefix="/roles", tags=["Roles de Servicio"])

sheets_service = GoogleSheetsService()
role_service = RoleService(sheets_service)
area_service = AreaService(sheets_service)


@router.get("", response_model=RolServicioResponse)
async def get_roles(
    mes: int = Query(..., ge=1, le=12),
    anio: int = Query(..., ge=2020),
    area: str = Query(...),
    current_user: User = Depends(get_current_user)
):
    """Get roles for a specific month, year and area.
    SECURITY: Users can only view roles for their own area unless admin/jefe.
    """
    # Admin and jefes can view any area
    user_roles = current_user.roles or []
    is_privileged = any(r in user_roles for r in [1, 2, 3, 4])  # jefes + admin
    
    if not is_privileged:
        user_areas = [a.upper() for a in (current_user.areas or []) + (current_user.areas_consulta or [])]
        if area.upper() not in user_areas:
            raise HTTPException(status_code=403, detail="No tiene acceso a los roles de esta área")
    
    roles = await role_service.get_roles(mes, anio, area)
    if not roles:
        raise HTTPException(status_code=404, detail="No se encontraron roles para estos parámetros")
    return roles


@router.post("", response_model=dict)
async def save_roles(
    data: RolServicioResponse,
    current_user: User = Depends(require_jefe_or_admin)
):
    """Save roles (jefe_area+ or admin)."""
    # Check if area is locked
    locked = await area_service.is_area_locked(data.area, data.mes, data.anio)
    if locked:
        raise HTTPException(status_code=400, detail="El área está bloqueada para este mes")
    
    result = await role_service.save_roles(data.mes, data.anio, data.area, data.personas, current_user.id)
    auditoria.registrar(current_user, "Rol de servicio", "Guardó el rol", data.area,
                        f"Mes {data.mes:02d}/{data.anio} · {len(data.personas)} persona(s)")
    return result


@router.put("/celda", response_model=dict)
async def update_celda(
    data: RolCeldaRequest,
    current_user: User = Depends(require_jefe_or_admin)
):
    """Update a single cell in the role sheet."""
    # Check if area is locked
    locked = await area_service.is_area_locked(data.area, data.mes, data.anio)
    if locked:
        raise HTTPException(status_code=400, detail="El área está bloqueada para este mes")
    
    result = await role_service.update_celda(
        data.mes, data.anio, data.area, data.persona, data.dia, data.turno
    )
    if "error" in result:
        raise HTTPException(status_code=400, detail=result["error"])
    auditoria.registrar(current_user, "Rol de servicio", "Modificó una celda del rol", data.area,
                        f"Mes {data.mes:02d}/{data.anio} · {data.persona}: día {data.dia} → {data.turno or '(vacío)'}")
    return result


@router.post("/sync", response_model=dict)
async def sync_roles(
    data: RolSyncRequest,
    current_user: User = Depends(require_jefe_or_admin)
):
    """Sync complete role data."""
    locked = await area_service.is_area_locked(data.area, data.mes, data.anio)
    if locked:
        raise HTTPException(status_code=400, detail="El área está bloqueada para este mes")
    
    result = await role_service.sync_roles(data.mes, data.anio, data.area, data.datos, current_user.id)
    auditoria.registrar(current_user, "Rol de servicio", "Sincronizó el rol completo", data.area, f"Mes {data.mes:02d}/{data.anio}")
    return result


@router.post("/finalizar", response_model=dict)
async def finalizar_rol(
    data: RolFinalizarRequest,
    current_user: User = Depends(require_jefe_or_admin)
):
    """Mark role as finalized."""
    result = await role_service.finalizar_rol(data.mes, data.anio, data.area)
    auditoria.registrar(current_user, "Rol de servicio", "Finalizó el rol", data.area, f"Mes {data.mes:02d}/{data.anio}")
    return result


@router.post("/desfinalizar", response_model=dict)
async def desfinalizar_rol(
    data: RolFinalizarRequest,
    current_user: User = Depends(require_jefe_or_admin)
):
    """Unmark role as finalized (jefe_division+ or admin only)."""
    if 3 not in current_user.roles and 4 not in current_user.roles:
        raise HTTPException(status_code=403, detail="Se requiere jefe de división o admin")
    
    result = await role_service.desfinalizar_rol(data.mes, data.anio, data.area)
    auditoria.registrar(current_user, "Rol de servicio", "Reabrió el rol", data.area, f"Mes {data.mes:02d}/{data.anio}")
    return result


@router.get("/borrador")
async def get_borrador(
    hoja: str = Query(..., description="Pestana destino, p. ej. 'ENERO 2027'"),
    area: str = Query(..., min_length=2),
    current_user: User = Depends(require_jefe_or_admin),
):
    """Borrador del rol de `hoja` para `area`, continuando el patron de cada
    persona desde los meses anteriores. Solo para celdas vacias; no escribe
    nada (el panel lo aplica tras la revision del jefe)."""
    info = parse_hoja(hoja)
    if not info:
        raise HTTPException(status_code=400, detail="Pestana invalida")
    roles = current_user.roles or []
    if 4 not in roles:
        mias = {_norm_area(a) for a in (current_user.areas or [])}
        if _norm_area(area) not in mias:
            raise HTTPException(status_code=403, detail="Solo puede preparar el borrador de su area")
    mes, anio = info
    m1, a1 = (12, anio - 1) if mes == 1 else (mes - 1, anio)
    m2, a2 = (12, a1 - 1) if m1 == 1 else (m1 - 1, a1)
    try:
        destino = await sheets_service.get_range(hoja, "A:AJ")
        anterior = await sheets_service.get_range(nombre_hoja(m1, a1), "A:AJ", ttl=300)
    except Exception:
        raise HTTPException(status_code=503, detail="No se pudieron leer los meses del rol. Intente de nuevo.")
    if not anterior or len(anterior) < 2:
        raise HTTPException(status_code=404, detail=f"No hay rol de {nombre_hoja(m1, a1)} para tomar el patron")
    try:
        anterior2 = await sheets_service.get_range(nombre_hoja(m2, a2), "A:AJ", ttl=300)
    except Exception:
        anterior2 = None
    personas = generar_borrador(
        (anio, mes, destino), (a1, m1, anterior), (a2, m2, anterior2) if anterior2 else None, area,
    )
    return {
        "hoja": hoja, "area": area,
        "desde": [nombre_hoja(m1, a1)] + ([nombre_hoja(m2, a2)] if anterior2 else []),
        "personas": personas,
    }


@router.get("/turnos")
async def get_turnos(current_user: User = Depends(get_current_user)):
    """Turnos vigentes: pestana BD (A = nombre, B = horas) + catalogo unico.

    Codigos y colores salen de app/utils/turnos.py; nombre y horas, de BD.
    """
    rows = await sheets_service.get_range("BD")
    if not rows or len(rows) < 2:
        return {"turnos": catalogo_turnos(), "source": "default"}
    return {"turnos": turnos_desde_bd(rows[1:]), "source": "bd_sheet"}
