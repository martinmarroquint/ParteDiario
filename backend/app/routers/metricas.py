"""Panel de metricas del anio (solo administrador)."""
import logging

from fastapi import APIRouter, Depends, HTTPException, Query

from app.middleware.auth import require_admin
from app.models.user import User
from app.services import metricas
from app.services.exoneracion_service import ExoneracionService
from app.services.reporte_cambios import calcular_cambios, indice_padron
from app.services.sheets_service import GoogleSheetsService
from app.services.solicitud_service import HOJA_SOLICITUDES, SolicitudService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/metricas", tags=["Metricas"])

sheets_service = GoogleSheetsService()
solicitud_service = SolicitudService(sheets_service)
exoneracion_service = ExoneracionService(sheets_service)


@router.get("")
async def metricas_del_anio(
    anio: int = Query(..., ge=2020, le=2100),
    current_user: User = Depends(require_admin),
):
    try:
        filas_dm = await sheets_service.get_range("DESCANSOS_MEDICOS")
        exos = await exoneracion_service.listar(anio)
        filas_sol = await sheets_service.get_range(HOJA_SOLICITUDES)
        filas_cambios = await sheets_service.get_range("CAMBIOS", "A:M")
        filas_padron = await sheets_service.get_range("PERSONAL", "A:D", ttl=300)
    except Exception as e:
        logger.warning(f"Metricas: no se pudieron leer los registros: {e}")
        raise HTTPException(status_code=503, detail="No se pudieron leer los registros. Intente de nuevo.")
    if not filas_sol and not filas_dm:
        # Ambas hojas tienen cabecera: vacias a la vez es una lectura fallida, no "cero".
        raise HTTPException(status_code=503, detail="No se pudieron leer los registros. Intente de nuevo.")
    solicitudes = [x for x in (solicitud_service._row_seguro(r) for r in (filas_sol or [])[1:] if r) if x]
    cambios = calcular_cambios(anio, solicitudes, filas_cambios, indice_padron(filas_padron))
    return metricas.calcular(anio, filas_dm, exos, solicitudes, cambios)
