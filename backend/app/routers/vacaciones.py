import asyncio
import re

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
from app.services.saldo_vacaciones import CUPO_ANUAL, calcular_saldos, filtrar_por_permiso
from app.utils.hojas import nombre_hoja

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
    existentes = await sheets_service._get_sheet_ids()
    hojas = {m: nombre_hoja(m, anio) for m in range(1, 13)}
    disponibles = {m: h for m, h in hojas.items() if h in existentes}
    limite = asyncio.Semaphore(4)  # cuida la cuota de Google Sheets

    async def leer(mes: int, hoja: str):
        async with limite:
            try:
                return mes, await sheets_service.get_range(hoja, "A:AJ", ttl=300)
            except Exception:
                return mes, None

    leidos = dict(await asyncio.gather(*(leer(m, h) for m, h in disponibles.items())))
    meses = {m: filas for m, filas in leidos.items() if filas is not None}
    if disponibles and not meses:
        raise HTTPException(status_code=503, detail="No se pudieron leer los meses del rol. Intente de nuevo.")

    dni = (current_user.dni or "").strip()
    if not dni and re.fullmatch(r"\d{8}", (current_user.usuario or "").strip()):
        dni = current_user.usuario.strip()
    personas = filtrar_por_permiso(
        calcular_saldos(meses), current_user.roles, current_user.areas, dni, current_user.nombre,
    )
    return {
        "anio": anio,
        "cupo": CUPO_ANUAL,
        "descuentan": ["VACACIONES", "PERMISO A CUENTA DE VACACIONES"],
        "meses_leidos": sorted(meses),
        "meses_sin_hoja": sorted(m for m in hojas if m not in meses),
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
    return {"message": "Vacación eliminada correctamente"}
