"""Exoneraciones de esfuerzo fisico (indicador; no modifica el rol)."""
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.middleware.auth import get_current_user, require_jefe_or_admin
from app.models.user import User
from app.services import auditoria
from app.services.exoneracion_service import ExoneracionService
from app.services.ranking_medicos import descansos_del_anio, ranking
from app.services.saldo_vacaciones import dni_de_usuario, filtrar_por_permiso
from app.services.sheets_service import GoogleSheetsService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/exoneraciones", tags=["Exoneraciones"])


async def require_jefe_or_admin_o_lector(current_user: User = Depends(get_current_user)) -> User:
    """Jefes, admin y lectores (incluida Direccion): estadisticas."""
    if not set(current_user.roles or []) & {1, 2, 3, 4, 6, 7}:
        raise HTTPException(status_code=403, detail="No tiene permisos para ver esta estadística")
    return current_user

sheets_service = GoogleSheetsService()
exoneracion_service = ExoneracionService(sheets_service)


class ExoneracionCreate(BaseModel):
    dni: str = ""
    grado: str = ""
    nombre: str = Field(..., min_length=1, max_length=200)
    area: str = Field(..., min_length=1, max_length=200)
    desde: str = Field(..., min_length=10, max_length=10)
    hasta: str = Field(..., min_length=10, max_length=10)
    documento: str = ""
    observaciones: str = ""
    medico: str = Field(..., min_length=1, max_length=200)
    medico_especialidad: str = ""
    # Diagnostico CIE-10 (obligatorio): "J45.9 - Asma | M54.5 - Lumbago".
    cie10: str = Field("", max_length=3500)


@router.get("")
async def listar(
    anio: Optional[int] = Query(None, ge=2020, le=2100),
    current_user: User = Depends(get_current_user),
):
    """Exoneraciones visibles para la cuenta: admin y lectores todas, jefes
    sus areas (y las de consulta), el resto solo las propias."""
    try:
        todas = await exoneracion_service.listar(anio)
    except Exception as e:
        logger.error(f"No se pudo leer EXONERACIONES: {e}")
        raise HTTPException(status_code=503, detail="No se pudieron leer las exoneraciones. Intente de nuevo.")
    visibles = filtrar_por_permiso(
        todas, current_user.roles, current_user.areas, dni_de_usuario(current_user),
        current_user.nombre, current_user.areas_consulta,
    )
    return {"exoneraciones": visibles, "total": len(visibles)}


@router.get("/ranking-medicos")
async def ranking_medicos(
    anio: int = Query(..., ge=2020, le=2100),
    current_user: User = Depends(require_jefe_or_admin_o_lector),
):
    """Medicos ordenados por cuantos descansos medicos y exoneraciones
    otorgaron en el anio. Cada cuenta ve los registros de lo que puede ver
    (admin y lectores todo; jefes sus areas)."""
    try:
        filas_dm = await sheets_service.get_range("DESCANSOS_MEDICOS")
    except Exception as e:
        logger.warning(f"No se pudo leer DESCANSOS_MEDICOS: {e}")
        filas_dm = []
    try:
        exos = await exoneracion_service.listar(anio)
    except Exception as e:
        logger.warning(f"No se pudo leer EXONERACIONES: {e}")
        exos = []
    dni, nombre = dni_de_usuario(current_user), current_user.nombre
    args = (current_user.roles, current_user.areas, dni, nombre, current_user.areas_consulta)
    descansos = filtrar_por_permiso(descansos_del_anio(filas_dm, anio), *args)
    exos = filtrar_por_permiso(exos, *args)
    medicos = ranking(descansos, exos, anio)
    return {
        "anio": anio,
        "medicos": medicos,
        "total_descansos": sum(m["descansos"] for m in medicos),
        "total_exoneraciones": sum(m["exoneraciones"] for m in medicos),
    }


@router.post("", status_code=201)
async def crear(data: ExoneracionCreate, current_user: User = Depends(require_jefe_or_admin)):
    try:
        e = await exoneracion_service.crear(current_user, data.model_dump())
        auditoria.registrar(current_user, "Exoneraciones", "Registró exoneración de esfuerzo físico",
                            f"{data.grado} {data.nombre}".strip(),
                            f"Área: {data.area} · Del {data.desde} al {data.hasta} · Médico: {data.medico}"
                            + (f" · Documento: {data.documento}" if data.documento else ""))
        return {"exoneracion": e}
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))


@router.put("/{exoneracion_id}/anular")
async def anular(exoneracion_id: str, current_user: User = Depends(require_jefe_or_admin)):
    try:
        await exoneracion_service.anular(current_user, exoneracion_id)
        auditoria.registrar(current_user, "Exoneraciones", "Anuló exoneración", f"Registro {exoneracion_id}")
        return {"ok": True}
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))
