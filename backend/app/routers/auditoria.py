"""Consulta de la auditoria del sistema (solo administrador)."""
from fastapi import APIRouter, Depends, HTTPException, Query

from app.middleware.auth import require_admin
from app.models.user import User
from app.services import auditoria

router = APIRouter(prefix="/auditoria", tags=["Auditoria"])


@router.get("")
async def listar_auditoria(
    limite: int = Query(2000, ge=1, le=10000),
    current_user: User = Depends(require_admin),
):
    try:
        registros = await auditoria.listar(limite)
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    return {"registros": registros, "total": len(registros)}
