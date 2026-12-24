"""Auditoria del sistema: quien hizo que, cuando y sobre que.

Lo escribe SOLO el backend, despues de que la operacion salio bien: desde el
navegador no se puede saltar ni falsear. Hoja AUDITORIA (se crea sola).

Los cambios de celdas del rol siguen en la hoja CAMBIOS (los registra el Apps
Script, ahora con el responsable real que pone el proxy).
"""
import asyncio
import logging

from app.services.sheets_service import GoogleSheetsService
from app.utils.hojas import ahora_lima_iso

logger = logging.getLogger(__name__)

HOJA_AUDITORIA = "AUDITORIA"
HEADER_AUDITORIA = ["FECHA", "USUARIO_ID", "USUARIO", "NOMBRE", "ROLES", "MODULO", "ACCION", "OBJETO", "DETALLE"]

_sheets = GoogleSheetsService()
# Cola con UN solo escritor: los registros salen de a uno y en orden, asi la
# auditoria nunca satura el Apps Script (al inicio de turno hay rafagas).
_cola: asyncio.Queue | None = None
_escritor: asyncio.Task | None = None
_REINTENTOS = 3


def _celda(valor) -> str:
    """Texto seguro para la hoja: sin formulas (un nombre "=..." se ejecutaria)."""
    t = " ".join(str(valor if valor is not None else "").split())[:1000]
    return "'" + t if t[:1] in ("=", "+", "-", "@") else t


def fila(user, modulo: str, accion: str, objeto: str = "", detalle: str = "") -> list:
    return [_celda(x) for x in (
        ahora_lima_iso(),
        getattr(user, "id", "") if user else "",
        getattr(user, "usuario", "") if user else "",
        getattr(user, "nombre", "") if user else "Sistema",
        ",".join(str(r) for r in (getattr(user, "roles", None) or [])) if user else "",
        modulo, accion, objeto, detalle,
    )]


async def _escribir(valores: list, detalle_pendiente=None) -> None:
    if detalle_pendiente is not None:
        try:
            valores[-1] = _celda(await detalle_pendiente)
        except Exception as e:
            logger.warning(f"AUDITORIA: no se pudo armar el detalle: {e}")
    for intento in range(1, _REINTENTOS + 1):
        try:
            await _sheets.asegurar_hoja(HOJA_AUDITORIA, HEADER_AUDITORIA)
            r = await _sheets.append_row(HOJA_AUDITORIA, valores)
            if isinstance(r, dict) and r.get("success") is False:
                raise RuntimeError(r.get("error") or "Apps Script rechazo la fila")
            return
        except Exception as e:
            if intento == _REINTENTOS:
                # La accion ya se hizo: no se revierte, pero queda completa en el log.
                logger.error(f"AUDITORIA no registrada tras {intento} intentos {valores}: {e}")
                return
            await asyncio.sleep(2 * intento)


async def _trabajar() -> None:
    while True:
        valores, pendiente = await _cola.get()
        try:
            await _escribir(valores, pendiente)
        finally:
            _cola.task_done()


def registrar(user, modulo: str, accion: str, objeto: str = "", detalle="") -> None:
    """Encola el registro (no demora la respuesta). Nunca lanza.

    `detalle` puede ser texto o una corrutina que lo calcula (se espera en el
    segundo plano, p. ej. si hay que leer nombres de la hoja)."""
    global _cola, _escritor
    pendiente = detalle if asyncio.iscoroutine(detalle) else None
    try:
        valores = fila(user, modulo, accion, objeto, "" if pendiente else detalle)
        if _cola is None:
            _cola = asyncio.Queue()
        if _escritor is None or _escritor.done():
            _escritor = asyncio.get_running_loop().create_task(_trabajar())
        _cola.put_nowait((valores, pendiente))
    except Exception as e:
        if pendiente is not None:
            pendiente.close()
        logger.error(f"AUDITORIA no registrada ({modulo}/{accion}): {e}")


_ROL_TEXTO = {
    0: "Usuario", 1: "Jefe de Área", 2: "Jefe de Departamento", 3: "Jefe de División",
    4: "Administrador", 5: "Trámite Documentario", 6: "Ve otras áreas", 7: "Dirección", 8: "Ve el rancho",
}


def roles_texto(roles) -> str:
    return " + ".join(_ROL_TEXTO.get(int(r), str(r)) for r in (roles or [])) or "(sin rol)"


def diferencias(antes: dict, despues: dict, etiquetas: dict) -> str:
    """'Roles: 0 → 1,8; Activo: Sí → No' solo con los campos que cambiaron."""
    def txt(v):
        if isinstance(v, bool):
            return "Sí" if v else "No"
        if isinstance(v, (list, tuple, set)):
            return ", ".join(str(x) for x in v) or "(ninguna)"
        return str(v) if v not in (None, "") else "(vacío)"
    partes = []
    for campo, etiqueta in etiquetas.items():
        if campo not in despues or despues[campo] is None:
            continue
        a, d = antes.get(campo), despues[campo]
        if txt(a) != txt(d):
            partes.append(f"{etiqueta}: {txt(a)} → {txt(d)}")
    return "; ".join(partes) or "Sin cambios en los datos"


async def listar(limite: int = 2000) -> list[dict]:
    """Registros mas recientes primero. RuntimeError si no se pudo leer."""
    await _sheets.asegurar_hoja(HOJA_AUDITORIA, HEADER_AUDITORIA)
    rows = await _sheets.get_range(HOJA_AUDITORIA)
    if not rows:
        raise RuntimeError("No se pudo leer la auditoría. Intente de nuevo en unos segundos.")
    claves = ["fecha", "usuario_id", "usuario", "nombre", "roles", "modulo", "accion", "objeto", "detalle"]
    out = [dict(zip(claves, (list(r) + [""] * len(claves))[:len(claves)])) for r in rows[1:] if r and any(r)]
    out.sort(key=lambda x: x["fecha"], reverse=True)
    return out[:limite]
