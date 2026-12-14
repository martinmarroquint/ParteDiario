"""Encargados temporales (suplencias) de los jefes de la cadena de aprobacion.

Cuando un jefe no esta (vacaciones, licencia, comision), el Administrador le
asigna un ENCARGADO por un periodo. Mientras la encargatura este vigente, el
encargado puede validar las solicitudes que esperan en el paso de ese jefe,
con su mismo nivel. Queda registrado en el historial de cada solicitud.

Hoja SUPLENCIAS (se crea sola):
  A id | B titular_id | C titular_nombre | D suplente_id | E suplente_nombre
  F desde (YYYY-MM-DD) | G hasta (YYYY-MM-DD o vacio = hasta finalizarla)
  H estado (ACTIVA/FINALIZADA) | I motivo | J creado_por | K creado_en
  L finalizado_en
"""
import logging
import uuid
from datetime import date
from typing import Optional

from app.services.sheets_service import GoogleSheetsService
from app.services.user_service import UserService
from app.utils.hojas import hoy_lima, ahora_lima_iso

logger = logging.getLogger(__name__)

HOJA_SUPLENCIAS = "SUPLENCIAS"
SUPLENCIAS_HEADER = [
    "id", "titular_id", "titular_nombre", "suplente_id", "suplente_nombre",
    "desde", "hasta", "estado", "motivo", "creado_por", "creado_en", "finalizado_en",
]
ACTIVA = "ACTIVA"
FINALIZADA = "FINALIZADA"
NIVELES_JEFE = (1, 2, 3)


def _fecha(valor: str) -> Optional[date]:
    try:
        return date.fromisoformat(str(valor or "").strip()[:10])
    except ValueError:
        return None


def _a_dict(row: list) -> dict:
    def v(i):
        return row[i] if len(row) > i else ""
    return {
        "id": v(0),
        "titular_id": int(v(1)) if str(v(1)).isdigit() else 0,
        "titular_nombre": v(2),
        "suplente_id": int(v(3)) if str(v(3)).isdigit() else 0,
        "suplente_nombre": v(4),
        "desde": v(5),
        "hasta": v(6),
        "estado": (v(7) or ACTIVA).upper(),
        "motivo": v(8),
        "creado_por": v(9),
        "creado_en": v(10),
        "finalizado_en": v(11),
    }


def vigente(s: dict, hoy: Optional[date] = None) -> bool:
    """ACTIVA y hoy dentro de [desde, hasta] (hasta vacio = sin fecha de fin)."""
    if s.get("estado") != ACTIVA:
        return False
    hoy = hoy or hoy_lima()
    desde = _fecha(s.get("desde")) or date.min
    hasta = _fecha(s.get("hasta")) or date.max
    return desde <= hoy <= hasta


class SuplenciaService:
    def __init__(self, sheets_service: GoogleSheetsService):
        self.sheets = sheets_service
        self.user_service = UserService(sheets_service)

    async def listar(self) -> list[dict]:
        await self.sheets.asegurar_hoja(HOJA_SUPLENCIAS, SUPLENCIAS_HEADER)
        rows = await self.sheets.get_range(HOJA_SUPLENCIAS)
        out = [_a_dict(r) for r in (rows[1:] if rows else []) if r and r[0]]
        hoy = hoy_lima()
        for s in out:
            s["vigente"] = vigente(s, hoy)
        out.sort(key=lambda s: (not s["vigente"], s.get("creado_en") or ""), reverse=False)
        return out

    async def vigentes_por_titular(self) -> dict[int, list[dict]]:
        """{titular_id: [suplencia vigente, ...]}. Si la hoja no se puede leer,
        devuelve {} (la cadena sigue funcionando con los titulares)."""
        try:
            rows = await self.sheets.get_range(HOJA_SUPLENCIAS)
        except Exception as e:
            logger.warning(f"No se pudo leer SUPLENCIAS: {e}")
            return {}
        hoy = hoy_lima()
        out: dict[int, list[dict]] = {}
        for r in rows[1:] if rows else []:
            if not r or not r[0]:
                continue
            s = _a_dict(r)
            if s["titular_id"] and s["suplente_id"] and vigente(s, hoy):
                out.setdefault(s["titular_id"], []).append(s)
        return out

    async def crear(self, admin, titular_id: int, suplente_id: int,
                    desde: str = "", hasta: str = "", motivo: str = "") -> dict:
        if 4 not in (admin.roles or []):
            raise PermissionError("Solo el administrador asigna encargados")
        if titular_id == suplente_id:
            raise ValueError("El encargado debe ser una persona distinta al jefe")

        titular = await self.user_service.get_user_by_id(titular_id)
        if not titular:
            raise ValueError("No se encontro al jefe titular")
        if not any(r in NIVELES_JEFE for r in (titular.roles or [])):
            raise ValueError(f"{titular.nombre} no es jefe de area, departamento ni division")
        suplente = await self.user_service.get_user_by_id(suplente_id)
        if not suplente or not suplente.activo:
            raise ValueError("El encargado debe tener un usuario activo en el sistema")

        hoy = hoy_lima()
        f_desde = _fecha(desde) or hoy
        f_hasta = _fecha(hasta) if hasta else None
        if f_hasta and f_hasta < f_desde:
            raise ValueError("La fecha de fin no puede ser anterior a la de inicio")

        # Un titular tiene un solo encargado a la vez: se cierran los anteriores.
        for s in await self.listar():
            if s["titular_id"] == titular_id and s["estado"] == ACTIVA:
                await self._cerrar(s["id"])

        nueva = {
            "id": str(uuid.uuid4())[:8],
            "titular_id": titular_id,
            "titular_nombre": titular.nombre,
            "suplente_id": suplente_id,
            "suplente_nombre": suplente.nombre,
            "desde": f_desde.isoformat(),
            "hasta": f_hasta.isoformat() if f_hasta else "",
            "estado": ACTIVA,
            "motivo": (motivo or "").strip()[:200],
            "creado_por": admin.nombre,
            "creado_en": ahora_lima_iso(),
            "finalizado_en": "",
        }
        await self.sheets.asegurar_hoja(HOJA_SUPLENCIAS, SUPLENCIAS_HEADER)
        await self.sheets.append_row(HOJA_SUPLENCIAS, [str(nueva[k]) for k in SUPLENCIAS_HEADER])
        logger.info(f"Encargatura {nueva['id']}: {suplente.nombre} por {titular.nombre} (por {admin.nombre})")
        nueva["vigente"] = vigente(nueva, hoy)
        return nueva

    async def finalizar(self, admin, suplencia_id: str) -> None:
        if 4 not in (admin.roles or []):
            raise PermissionError("Solo el administrador finaliza encargaturas")
        if not await self._cerrar(suplencia_id):
            raise ValueError("No se encontro la encargatura")

    async def _cerrar(self, suplencia_id: str) -> bool:
        idx = await self.sheets.find_row_index(HOJA_SUPLENCIAS, 0, suplencia_id)
        if not idx:
            return False
        await self.sheets.update_range(HOJA_SUPLENCIAS, f"H{idx}:H{idx}", [[FINALIZADA]])
        await self.sheets.update_range(HOJA_SUPLENCIAS, f"L{idx}:L{idx}", [[ahora_lima_iso()]])
        return True
