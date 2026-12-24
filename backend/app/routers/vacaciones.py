
from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Optional

from app.models.vacacion import (
    Vacacion, VacacionCreate,
    VacacionResponse, VacacionListResponse
)
from app.services.vacacion_service import VacacionService
from app.services.sheets_service import GoogleSheetsService
from app.middleware.auth import get_current_user, require_jefe_or_admin, require_escritura
from app.models.user import User
from app.services import auditoria
from app.services.saldo_vacaciones import dni_de_usuario, CUPO_ANUAL, calcular_saldos, filtrar_por_permiso
from app.services.meses_anio import leer_meses_del_anio

router = APIRouter(prefix="/vacaciones", tags=["Vacaciones"])

sheets_service = GoogleSheetsService()
vacacion_service = VacacionService(sheets_service)


@router.get("", response_model=VacacionListResponse)
async def get_vacaciones(
    area: Optional[str] = Query(None),
    anio: Optional[int] = Query(None, ge=2020),
    current_user: User = Depends(get_current_user)
):
    """Get vacations based on user permissions."""
    vacaciones = await vacacion_service.get_vacaciones(
        current_user.id, area=area, anio=anio
    )
    return VacacionListResponse(vacaciones=vacaciones, total=len(vacaciones))


@router.get("/saldo")
async def get_saldo_vacaciones(
    anio: int = Query(..., ge=2020, le=2100),
    current_user: User = Depends(get_current_user),
):
    """Saldo anual de vacaciones (30 dias; descuentan VACACIONES y PCV).

    Se calcula desde las pestanas de los meses del anio. El administrador ve
    a todos, cada jefe a su area y cada efectivo solo su propio saldo.
    """
    try:
        meses, sin_hoja = await leer_meses_del_anio(sheets_service, anio)
    except RuntimeError:
        raise HTTPException(status_code=503, detail="No se pudieron leer los meses del rol. Intente de nuevo.")

    dni = dni_de_usuario(current_user)
    personas = filtrar_por_permiso(
        calcular_saldos(meses), current_user.roles, current_user.areas, dni, current_user.nombre,
        current_user.areas_consulta,
    )
    return {
        "anio": anio,
        "cupo": CUPO_ANUAL,
        "descuentan": ["VACACIONES", "PERMISO A CUENTA DE VACACIONES"],
        "meses_leidos": sorted(meses),
        "meses_sin_hoja": sin_hoja,
        "personas": personas,
    }


@router.get("/mis", response_model=VacacionListResponse)
async def get_mis_vacaciones(
    anio: Optional[int] = Query(None, ge=2020),
    current_user: User = Depends(get_current_user)
):
    """Get current user's vacations."""
    vacaciones = await vacacion_service.get_mis_vacaciones(current_user.id, anio=anio)
    return VacacionListResponse(vacaciones=vacaciones, total=len(vacaciones))


@router.post("", response_model=VacacionResponse, status_code=201)
async def registrar_vacacion(
    data: VacacionCreate,
    current_user: User = Depends(require_escritura)
):
    """Register vacation (any user for their area, salvo solo-lectura)."""
    try:
        vacacion = await vacacion_service.registrar_vacacion(current_user.id, data)
        auditoria.registrar(current_user, "Vacaciones", "Registró vacaciones" if data.tipo == "V" else "Registró PCV",
                            getattr(vacacion, "usuario_nombre", "") or f"Usuario #{data.usuario_id}",
                            f"Del {data.fecha_inicio} al {data.fecha_fin}")
        return VacacionResponse(vacacion=vacacion)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/{vacacion_id}")
async def eliminar_vacacion(
    vacacion_id: str,
    current_user: User = Depends(require_jefe_or_admin)
):
    """Delete a vacation record (jefe_area+ or admin)."""
    result = await vacacion_service.eliminar_vacacion(vacacion_id)
    if not result:
        raise HTTPException(status_code=404, detail="Vacación no encontrada")
    auditoria.registrar(current_user, "Vacaciones", "Eliminó vacaciones", f"Registro {vacacion_id}")
    return {"message": "Vacación eliminada correctamente"}
