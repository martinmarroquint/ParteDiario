import logging
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.models.solicitud import (
    SolicitudCreate, SolicitudApprove, SolicitudReject, SolicitudCancel,
    SolicitudResponse, SolicitudListResponse, SolicitudStats,
)
from app.services.solicitud_service import SolicitudService, NIVEL_DIRECCION
from app.services.sheets_service import GoogleSheetsService
from app.middleware.auth import get_current_user, require_jefe_or_admin
from app.models.user import User
from app.services import auditoria
from app.services.reporte_cambios import calcular_cambios, indice_padron
from app.services.saldo_vacaciones import dni_de_usuario, filtrar_por_permiso

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/solicitudes", tags=["Solicitudes de Cambio"])

sheets_service = GoogleSheetsService()
solicitud_service = SolicitudService(sheets_service)


# ============================================
# Role helpers
# ============================================

def _user_is_jefe(user: User) -> bool:
    if hasattr(user, "roles") and user.roles:
        return any(r in user.roles for r in [1, 2, 3])
    return False


def _user_is_admin(user: User) -> bool:
    if hasattr(user, "roles") and user.roles:
        return 4 in user.roles
    return False


def _user_max_role(user: User) -> int:
    if hasattr(user, "roles") and user.roles:
        return max(user.roles)
    return 0


# ============================================
# Endpoints
# ============================================

async def _lista(consulta, que: str, user_id: int) -> SolicitudListResponse:
    """Listado de solicitudes. Si la lectura falla responde 503, NUNCA una
    lista vacia: el front no podria distinguirla de "no hay nada" y la
    bandeja le decia al jefe que no tenia pendientes."""
    try:
        solicitudes = await consulta
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.exception(f"Error getting {que} for user {user_id}: {e}")
        raise HTTPException(status_code=503, detail="No se pudieron cargar las solicitudes. Intente de nuevo.")
    return SolicitudListResponse(solicitudes=solicitudes, total=len(solicitudes))


@router.get("", response_model=SolicitudListResponse)
async def get_mis_solicitudes(current_user: User = Depends(get_current_user)):
    """Get solicitudes created by the current user."""
    return await _lista(solicitud_service.get_solicitudes_propias(current_user.id), "mis solicitudes", current_user.id)


@router.get("/bandeja", response_model=SolicitudListResponse)
async def get_bandeja(current_user: User = Depends(get_current_user)):
    """Get solicitudes the user can act on (permission-filtered inbox)."""
    return await _lista(solicitud_service.get_bandeja(current_user.id), "bandeja", current_user.id)


@router.get("/estadisticas", response_model=SolicitudStats)
async def get_estadisticas(current_user: User = Depends(get_current_user)):
    """Get counts by status for the current user."""
    try:
        return await solicitud_service.get_estadisticas(current_user.id)
    except Exception as e:
        logger.exception(f"Error getting estadisticas for user {current_user.id}: {e}")
        return SolicitudStats(
            total_solicitudes=0, pendientes=0, aprobadas=0, desaprobadas=0, canceladas=0
        )


@router.get("/revisadas", response_model=SolicitudListResponse)
async def get_revisadas(current_user: User = Depends(get_current_user)):
    """Solicitudes en las que el usuario ya actuo (para ver su resultado)."""
    return await _lista(solicitud_service.get_revisadas(current_user.id), "revisadas", current_user.id)


# ============================================
# Encargados temporales (solo administrador)
# ============================================

class SuplenciaCreate(BaseModel):
    titular_id: int = Field(..., ge=1)
    suplente_id: int = Field(..., ge=1)
    desde: str = Field("", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    hasta: str = Field("", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    motivo: str = Field("", max_length=200)


def _contexto(request: Request) -> dict:
    """IP y navegador del firmante (detras de Cloudflare Tunnel)."""
    h = request.headers
    ip = (h.get("cf-connecting-ip") or (h.get("x-forwarded-for") or "").split(",")[0].strip()
          or (request.client.host if request.client else ""))
    return {"ip": ip, "agente": h.get("user-agent", "")}


def _puede_ver(solicitud, user: User) -> bool:
    """Solicitante, quien esta o estuvo en la cadena, Direccion o admin."""
    if solicitud.solicitante_id == user.id or 4 in (user.roles or []):
        return True
    if NIVEL_DIRECCION in (user.roles or []) and any(
            p.get("nivel") == NIVEL_DIRECCION for p in (solicitud.cadena or [])):
        return True
    if any(int(p.get("user_id") or 0) == int(user.id) for p in (solicitud.cadena or [])):
        return True
    return any(int(h.get("aprobador_id") or 0) == int(user.id) for h in (solicitud.historial or []))


def _solo_admin(user: User) -> None:
    if not _user_is_admin(user):
        raise HTTPException(status_code=403, detail="Solo el administrador gestiona encargados")


@router.get("/suplencias/lista")
async def listar_suplencias(current_user: User = Depends(get_current_user)):
    _solo_admin(current_user)
    return {"suplencias": await solicitud_service.suplencias.listar()}


@router.post("/suplencias", status_code=201)
async def crear_suplencia(data: SuplenciaCreate, current_user: User = Depends(get_current_user)):
    _solo_admin(current_user)
    try:
        s = await solicitud_service.suplencias.crear(
            current_user, data.titular_id, data.suplente_id, data.desde, data.hasta, data.motivo)
        auditoria.registrar(current_user, "Solicitudes", "Asignó encargado temporal",
                            f"{s.get('titular_nombre') or data.titular_id} → {s.get('suplente_nombre') or data.suplente_id}",
                            f"Del {data.desde} al {data.hasta}" + (f" · Motivo: {data.motivo}" if data.motivo else ""))
        return {"suplencia": s}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.put("/suplencias/{suplencia_id}/finalizar")
async def finalizar_suplencia(suplencia_id: str, current_user: User = Depends(get_current_user)):
    _solo_admin(current_user)
    try:
        await solicitud_service.suplencias.finalizar(current_user, suplencia_id)
        auditoria.registrar(current_user, "Solicitudes", "Finalizó encargatura temporal", f"Encargatura {suplencia_id}")
        return {"ok": True}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.get("/conducto-regular")
async def get_conducto_regular(current_user: User = Depends(get_current_user)):
    """Arbol de jefaturas por area e inconsistencias (administrador)."""
    if not _user_is_admin(current_user):
        raise HTTPException(status_code=403, detail="Solo el administrador gestiona el conducto regular")
    try:
        return await solicitud_service.conducto_regular()
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.get("/todas", response_model=SolicitudListResponse)
async def get_todas(current_user: User = Depends(get_current_user)):
    """Todas las solicitudes registradas, solo para ver (administrador)."""
    if not _user_is_admin(current_user):
        raise HTTPException(status_code=403, detail="Solo el administrador ve todas las solicitudes")
    try:
        solicitudes = await solicitud_service.get_todas()
        return SolicitudListResponse(solicitudes=solicitudes, total=len(solicitudes))
    except Exception as e:
        logger.exception(f"Error getting todas las solicitudes: {e}")
        raise HTTPException(status_code=503, detail="No se pudieron leer las solicitudes. Intente de nuevo.")


@router.get("/reporte-cambios")
async def reporte_anual_cambios(
    anio: int = Query(..., ge=2020, le=2100),
    current_user: User = Depends(require_jefe_or_admin),
):
    """Cambios de turno del anio por persona: solicitudes aprobadas por el
    sistema + cambios directos del administrador (con oficio o sin el).
    Jefes: su area; administrador: todos."""
    from app.services.solicitud_service import HOJA_SOLICITUDES
    try:
        filas_sol = await sheets_service.get_range(HOJA_SOLICITUDES)
        filas_cambios = await sheets_service.get_range("CAMBIOS", "A:M")
        filas_padron = await sheets_service.get_range("PERSONAL", "A:D", ttl=300)
    except Exception:
        raise HTTPException(status_code=503, detail="No se pudieron leer los registros. Intente de nuevo.")
    solicitudes = [x for x in (solicitud_service._row_seguro(r) for r in (filas_sol or [])[1:] if r) if x]
    personas = calcular_cambios(anio, solicitudes, filas_cambios, indice_padron(filas_padron))
    dni = dni_de_usuario(current_user)
    personas = filtrar_por_permiso(personas, current_user.roles, current_user.areas, dni, current_user.nombre,
                                   current_user.areas_consulta)
    return {"anio": anio, "personas": personas}


@router.get("/{solicitud_id}", response_model=SolicitudResponse)
async def get_solicitud(solicitud_id: str, current_user: User = Depends(get_current_user)):
    """Get a single solicitud with full history.
    
    Authorization: Only the requester, reviewers in the approval chain, or admins can view.
    """
    solicitud = await solicitud_service.get_solicitud(solicitud_id)
    if not solicitud:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    
    # Authorization check: requester, chain members, or admin
    if not _puede_ver(solicitud, current_user):
        raise HTTPException(status_code=403, detail="No tiene permisos para ver esta solicitud")
    return SolicitudResponse(solicitud=solicitud)


@router.get("/{solicitud_id}/verificar")
async def verificar_firmas_solicitud(solicitud_id: str, current_user: User = Depends(get_current_user)):
    """Verifica las firmas electronicas: sello, contenido y encadenamiento."""
    solicitud = await solicitud_service.get_solicitud(solicitud_id)
    if not solicitud:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    if not _puede_ver(solicitud, current_user):
        raise HTTPException(status_code=403, detail="No tiene permisos para ver esta solicitud")
    from app.services.firma_solicitud import verificar
    return verificar(solicitud)


def _resumen(s) -> str:
    """'Día 5: M → N; Día 6: ...' de cada participante (para la auditoria)."""
    partes = []
    for p in (s.participantes or []):
        cambios = ", ".join(f"día {c.dia}: {c.turno_actual or 'S/T'} → {c.turno_nuevo}" for c in (p.cambios or []))
        partes.append(f"{p.nombre} ({cambios})")
    return f"{s.tipo_cambio} · {s.mes:02d}/{s.anio} · " + "; ".join(partes)


@router.post("", response_model=SolicitudResponse, status_code=201)
async def crear_solicitud(
    data: SolicitudCreate,
    current_user: User = Depends(get_current_user),
):
    """Create a new change request (any active user)."""
    try:
        solicitud = await solicitud_service.crear_solicitud(current_user.id, data)
        auditoria.registrar(current_user, "Solicitudes", "Solicitó cambio de turno", f"Solicitud {solicitud.id}", _resumen(solicitud))
        return SolicitudResponse(solicitud=solicitud)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        logger.error(f"Error de almacenamiento creando solicitud: {e}")
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.exception(f"Error creando solicitud: {e}")
        raise HTTPException(status_code=500, detail="Error interno al crear solicitud")


@router.put("/{solicitud_id}/approve", response_model=SolicitudResponse)
async def approve_solicitud(
    solicitud_id: str,
    data: SolicitudApprove,
    request: Request,
    current_user: User = Depends(get_current_user),
):
    """Approve a solicitud at the current level (firma electronica)."""
    try:
        solicitud = await solicitud_service.aprobar_solicitud(
            solicitud_id, current_user.id, data, _contexto(request)
        )
        final = solicitud.estado == "APROBADO"
        auditoria.registrar(current_user, "Solicitudes", "Registró cambio en el rol" if final else "Aprobó solicitud",
                            f"Solicitud {solicitud_id}", _resumen(solicitud)
                            + (f" · Obs.: {data.observaciones}" if getattr(data, "observaciones", "") else ""))
        return SolicitudResponse(solicitud=solicitud)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except RuntimeError as e:
        # Fallo al leer/escribir en Google Sheets: mensaje claro (y con CORS).
        logger.error(f"Error de almacenamiento en solicitud {solicitud_id}: {e}")
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.exception(f"Error inesperado en solicitud {solicitud_id}: {e}")
        raise HTTPException(status_code=500, detail="Error interno al procesar la solicitud. Revise su estado e intente nuevamente.")


@router.put("/{solicitud_id}/reject", response_model=SolicitudResponse)
async def reject_solicitud(
    solicitud_id: str,
    data: SolicitudReject,
    request: Request,
    current_user: User = Depends(get_current_user),
):
    """Reject a solicitud at the current level (firma electronica)."""
    try:
        solicitud = await solicitud_service.rechazar_solicitud(
            solicitud_id, current_user.id, data, _contexto(request)
        )
        auditoria.registrar(current_user, "Solicitudes", "Denegó solicitud", f"Solicitud {solicitud_id}",
                            _resumen(solicitud) + f" · Motivo: {getattr(data, 'motivo_rechazo', '')}")
        return SolicitudResponse(solicitud=solicitud)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except RuntimeError as e:
        # Fallo al leer/escribir en Google Sheets: mensaje claro (y con CORS).
        logger.error(f"Error de almacenamiento en solicitud {solicitud_id}: {e}")
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.exception(f"Error inesperado en solicitud {solicitud_id}: {e}")
        raise HTTPException(status_code=500, detail="Error interno al procesar la solicitud. Revise su estado e intente nuevamente.")


@router.put("/{solicitud_id}/cancel", response_model=SolicitudResponse)
async def cancel_solicitud(
    solicitud_id: str,
    data: SolicitudCancel,
    current_user: User = Depends(get_current_user),
):
    """Cancel a solicitud (only by the requester, only if pending)."""
    try:
        solicitud = await solicitud_service.cancelar_solicitud(
            solicitud_id, current_user.id, data
        )
        auditoria.registrar(current_user, "Solicitudes", "Canceló su solicitud", f"Solicitud {solicitud_id}", _resumen(solicitud))
        return SolicitudResponse(solicitud=solicitud)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except RuntimeError as e:
        # Fallo al leer/escribir en Google Sheets: mensaje claro (y con CORS).
        logger.error(f"Error de almacenamiento en solicitud {solicitud_id}: {e}")
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.exception(f"Error inesperado en solicitud {solicitud_id}: {e}")
        raise HTTPException(status_code=500, detail="Error interno al procesar la solicitud. Revise su estado e intente nuevamente.")
