"""Exoneraciones de esfuerzo fisico.

No modifican el rol: son un indicador con fecha de inicio y de fin (suelen
durar 15 dias) que la interfaz muestra en las celdas de esos dias, en el
parte diario y en un reporte anual. Las registran los jefes (de su area) y el
administrador (de cualquier area).

Hoja EXONERACIONES (se crea sola):
  A id | B dni | C grado | D nombre | E area | F desde (YYYY-MM-DD)
  G hasta (YYYY-MM-DD, incluido) | H dias | I documento | J observaciones
  K estado (VIGENTE/ANULADA) | L registrado_por | M registrado_en
  N anulado_por | O anulado_en | P medico | Q medico_especialidad
  R cie10 ("J45.9 - Asma | M54.5 - Lumbago"; columna agregada despues: las
    filas antiguas quedan vacias)
"""
import logging
import unicodedata
import uuid
from datetime import date
from typing import Optional

from app.services.sheets_service import GoogleSheetsService
from app.utils.hojas import ahora_lima_iso, hoy_lima

logger = logging.getLogger(__name__)

HOJA_EXONERACIONES = "EXONERACIONES"
EXONERACIONES_HEADER = [
    "id", "dni", "grado", "nombre", "area", "desde", "hasta", "dias",
    "documento", "observaciones", "estado", "registrado_por", "registrado_en",
    "anulado_por", "anulado_en", "medico", "medico_especialidad", "cie10",
]
MAX_CIE10 = 10
VIGENTE = "VIGENTE"
ANULADA = "ANULADA"
MAX_DIAS = 366
NIVELES_JEFE = (1, 2, 3)


def _clave(texto) -> str:
    s = unicodedata.normalize("NFKD", str(texto or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.upper().split())


def _fecha(valor) -> Optional[date]:
    try:
        return date.fromisoformat(str(valor or "").strip()[:10])
    except ValueError:
        return None


def _a_dict(row: list) -> dict:
    def v(i):
        return str(row[i]).strip() if len(row) > i and row[i] is not None else ""
    dias = v(7)
    return {
        "id": v(0), "dni": v(1), "grado": v(2), "nombre": v(3), "area": v(4),
        "desde": v(5)[:10], "hasta": v(6)[:10],
        "dias": int(dias) if dias.isdigit() else 0,
        "documento": v(8), "observaciones": v(9),
        "estado": (v(10) or VIGENTE).upper(),
        "registrado_por": v(11), "registrado_en": v(12),
        "anulado_por": v(13), "anulado_en": v(14),
        "medico": v(15), "medico_especialidad": v(16),
        "cie10": v(17),
    }


def _cie10(valor) -> str:
    """'COD - descripcion | ...' limpio: sin vacios ni repetidos, maximo 10."""
    vistos, out = set(), []
    for parte in str(valor or "").split("|"):
        t = " ".join(parte.split())[:300]
        cod = t.split(" - ")[0].strip().upper()
        if not cod or cod in vistos:
            continue
        vistos.add(cod)
        out.append(t)
    return " | ".join(out[:MAX_CIE10])


def puede_gestionar(user, area: str) -> bool:
    """Admin: cualquier area. Jefe: solo las areas que gestiona."""
    roles = set(user.roles or [])
    if 4 in roles:
        return True
    if not roles & set(NIVELES_JEFE):
        return False
    return _clave(area) in {_clave(a) for a in (user.areas or []) if a}


class ExoneracionService:
    def __init__(self, sheets_service: GoogleSheetsService):
        self.sheets = sheets_service

    async def listar(self, anio: Optional[int] = None) -> list[dict]:
        """Exoneraciones no anuladas; con `anio`, las que tocan ese anio."""
        await self.sheets.asegurar_hoja(HOJA_EXONERACIONES, EXONERACIONES_HEADER)
        rows = await self.sheets.get_range(HOJA_EXONERACIONES)
        hoy = hoy_lima()
        out = []
        for r in rows[1:] if rows else []:
            if not r or not str(r[0]).strip():
                continue
            e = _a_dict(r)
            if e["estado"] == ANULADA:
                continue
            desde, hasta = _fecha(e["desde"]), _fecha(e["hasta"])
            if not desde or not hasta:
                continue
            if anio and not (desde.year <= anio <= hasta.year):
                continue
            e["vigente"] = desde <= hoy <= hasta
            out.append(e)
        out.sort(key=lambda e: (e["desde"], e["nombre"]))
        return out

    async def crear(self, user, data: dict) -> dict:
        area = str(data.get("area") or "").strip()
        nombre = str(data.get("nombre") or "").strip()
        if not nombre:
            raise ValueError("Seleccione al personal")
        medico = str(data.get("medico") or "").strip()
        if not medico:
            raise ValueError("Seleccione el médico que otorga la exoneración")
        if not puede_gestionar(user, area):
            raise PermissionError("Solo el jefe del área o el administrador registra exoneraciones")
        desde, hasta = _fecha(data.get("desde")), _fecha(data.get("hasta"))
        if not desde or not hasta:
            raise ValueError("Fechas inválidas")
        if hasta < desde:
            raise ValueError("La fecha de término no puede ser anterior a la de inicio")
        cie10 = _cie10(data.get("cie10"))
        if not cie10:
            raise ValueError("Indique el diagnóstico CIE-10 de la exoneración")
        dias = (hasta - desde).days + 1
        if dias > MAX_DIAS:
            raise ValueError(f"La exoneración no puede superar {MAX_DIAS} días")

        nueva = {
            "id": str(uuid.uuid4())[:8],
            "dni": str(data.get("dni") or "").strip(),
            "grado": str(data.get("grado") or "").strip(),
            "nombre": nombre,
            "area": area,
            "desde": desde.isoformat(),
            "hasta": hasta.isoformat(),
            "dias": dias,
            "documento": str(data.get("documento") or "").strip()[:200],
            "observaciones": str(data.get("observaciones") or "").strip()[:500],
            "estado": VIGENTE,
            "registrado_por": user.nombre or f"user {user.id}",
            "registrado_en": ahora_lima_iso(),
            "anulado_por": "",
            "anulado_en": "",
            "medico": medico[:200],
            "medico_especialidad": str(data.get("medico_especialidad") or "").strip()[:100],
            "cie10": cie10,
        }
        await self.sheets.asegurar_hoja(HOJA_EXONERACIONES, EXONERACIONES_HEADER)
        await self._asegurar_columna_cie10()
        await self.sheets.append_row(HOJA_EXONERACIONES, [str(nueva[k]) for k in EXONERACIONES_HEADER])
        GoogleSheetsService.invalidate_sheet(HOJA_EXONERACIONES)
        logger.info(f"Exoneracion {nueva['id']}: {nombre} {nueva['desde']}..{nueva['hasta']} por {nueva['registrado_por']}")
        hoy = hoy_lima()
        nueva["vigente"] = desde <= hoy <= hasta
        return nueva

    _cie10_ok = False

    async def _asegurar_columna_cie10(self) -> None:
        """La hoja existente se creo sin la columna R: se le pone su cabecera.
        Una vez por proceso: no hace falta releer la hoja en cada registro."""
        if ExoneracionService._cie10_ok:
            return
        try:
            rows = await self.sheets.get_range(HOJA_EXONERACIONES)
            if rows and len(rows[0]) < len(EXONERACIONES_HEADER):
                await self.sheets.update_cell(HOJA_EXONERACIONES, "R1", "cie10")
            ExoneracionService._cie10_ok = bool(rows)
        except Exception as e:
            logger.warning(f"No se pudo agregar la cabecera cie10: {e}")

    async def anular(self, user, exoneracion_id: str) -> None:
        rows = await self.sheets.get_range(HOJA_EXONERACIONES)
        for idx, r in enumerate(rows or [], start=1):
            if idx == 1 or not r or str(r[0]).strip() != exoneracion_id:
                continue
            e = _a_dict(r)
            if not puede_gestionar(user, e["area"]):
                raise PermissionError("Solo el jefe del área o el administrador anula exoneraciones")
            if e["estado"] == ANULADA:
                return
            await self.sheets.update_range(
                HOJA_EXONERACIONES, f"K{idx}:O{idx}",
                [[ANULADA, e["registrado_por"], e["registrado_en"],
                  user.nombre or f"user {user.id}", ahora_lima_iso()]],
            )
            GoogleSheetsService.invalidate_sheet(HOJA_EXONERACIONES)
            logger.info(f"Exoneracion {exoneracion_id} anulada por {user.nombre}")
            return
        raise ValueError("No se encontró la exoneración")
