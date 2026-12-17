"""Firma electronica de las decisiones sobre solicitudes de cambio de turno.

Cada aprobacion, denegacion o registro deja en el historial una constancia:

  - quien firma (id, nombre, DNI) y con que cargo (Jefe de Area, Direccion...)
  - fecha y hora (Lima), IP y navegador desde donde firmo
  - metodo: "contraseña" (los jefes y Direccion la vuelven a escribir al
    firmar) o "sesion" (conformidad del compañero y registro del Administrador)
  - hash_contenido: SHA-256 del contenido EXACTO que se firmo (personas, dias,
    turnos, motivo). Si alguien edita la solicitud en la hoja, ya no coincide.
  - hash_anterior: sello de la firma previa. Las firmas quedan ENCADENADAS:
    borrar, reordenar o alterar una rompe la cadena.
  - sello: HMAC-SHA256 con una clave que solo conoce el servidor sobre todo
    lo anterior. Sin la clave nadie puede fabricar un sello valido.

Valor legal: firma electronica (Ley 27269). Para firma digital certificada
(DNIe / ReFirma de RENIEC) se agregaria un nuevo `metodo` sin tocar lo demas.

La clave es FIRMA_SECRET (o, si no esta definida, JWT_SECRET). Si la clave
cambia, las firmas anteriores ya no se pueden verificar: debe ser estable.
"""
import hashlib
import hmac
import json
from typing import Optional

from app.config import settings

VERSION_FIRMA = 1

CARGOS = {
    0: "Conformidad del compañero",
    1: "Jefe de Área",
    2: "Jefe de Departamento",
    3: "Jefe de División",
    7: "Dirección",
    4: "Administrador",
}


def _canon(obj) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _clave() -> bytes:
    clave = getattr(settings, "FIRMA_SECRET", "") or settings.JWT_SECRET or ""
    return clave.encode("utf-8")


def contenido_firmable(sol) -> dict:
    """Lo que el firmante aprueba: sin estado, cadena ni historial (cambian)."""
    return {
        "id": sol.id,
        "solicitante_id": int(sol.solicitante_id or 0),
        "solicitante_nombre": sol.solicitante_nombre or "",
        "tipo_cambio": sol.tipo_cambio or "",
        "area": sol.area_solicitante or "",
        "mes": int(sol.mes or 0),
        "anio": int(sol.anio or 0),
        "motivo": sol.motivo or "",
        "pormenores": sol.pormenores or "",
        "participantes": [
            {
                "nombre": p.nombre or "",
                "dni": p.dni or "",
                "cambios": [
                    {"dia": int(c.dia), "turno_actual": c.turno_actual or "", "turno_nuevo": c.turno_nuevo or ""}
                    for c in (p.cambios or [])
                ],
            }
            for p in (sol.participantes or [])
        ],
    }


def hash_contenido(sol) -> str:
    return hashlib.sha256(_canon(contenido_firmable(sol)).encode("utf-8")).hexdigest()


def _datos_sellados(entrada: dict) -> dict:
    f = entrada.get("firma") or {}
    return {
        "v": f.get("v"),
        "accion": entrada.get("accion"),
        "nivel": entrada.get("nivel"),
        "observaciones": entrada.get("observaciones") or "",
        "firmante_id": f.get("firmante_id"),
        "firmante_nombre": f.get("firmante_nombre"),
        "firmante_dni": f.get("firmante_dni") or "",
        "cargo": f.get("cargo"),
        "fecha": f.get("fecha"),
        "metodo": f.get("metodo"),
        "ip": f.get("ip") or "",
        "hash_contenido": f.get("hash_contenido"),
        "hash_anterior": f.get("hash_anterior") or "",
    }


def _sellar(entrada: dict) -> str:
    return hmac.new(_clave(), _canon(_datos_sellados(entrada)).encode("utf-8"), hashlib.sha256).hexdigest()


def ultimo_sello(historial: list) -> str:
    for h in reversed(historial or []):
        f = h.get("firma") if isinstance(h, dict) else None
        if f and f.get("sello"):
            return f["sello"]
    return ""


def cargo_de(nivel, encargado_de: str = "") -> str:
    base = CARGOS.get(nivel, f"Nivel {nivel}")
    return f"{base} (encargado de {encargado_de})" if encargado_de else base


def firmar_entrada(sol, entrada: dict, firmante, metodo: str,
                   ip: str = "", agente: str = "") -> dict:
    """Agrega la constancia de firma a `entrada` (antes de sumarla al historial)."""
    entrada["firma"] = {
        "v": VERSION_FIRMA,
        "firmante_id": int(getattr(firmante, "id", 0) or 0),
        "firmante_nombre": getattr(firmante, "nombre", "") or "",
        "firmante_dni": str(getattr(firmante, "dni", "") or getattr(firmante, "usuario", "") or ""),
        "cargo": cargo_de(entrada.get("nivel"), entrada.get("encargado_de") or ""),
        "fecha": entrada.get("fecha"),
        "metodo": metodo,
        "ip": (ip or "")[:64],
        "agente": (agente or "")[:200],
        "hash_contenido": hash_contenido(sol),
        "hash_anterior": ultimo_sello(sol.historial),
    }
    sello = _sellar(entrada)
    entrada["firma"]["sello"] = sello
    entrada["firma"]["codigo"] = sello[:10].upper()
    return entrada


def verificar(sol) -> dict:
    """Revisa cada firma del historial: sello, contenido y encadenamiento."""
    actual = hash_contenido(sol)
    firmas = []
    anterior = ""
    sin_firma = 0
    for i, h in enumerate(sol.historial or []):
        f: Optional[dict] = h.get("firma") if isinstance(h, dict) else None
        if not f:
            if h.get("accion") in ("APROBADO", "DESAPROBADO") and int(h.get("aprobador_id") or 0):
                sin_firma += 1
            continue
        sello_ok = bool(f.get("sello")) and hmac.compare_digest(_sellar(h), f.get("sello") or "")
        contenido_ok = f.get("hash_contenido") == actual
        cadena_ok = (f.get("hash_anterior") or "") == anterior
        firmas.append({
            "indice": i,
            "accion": h.get("accion"),
            "firmante_nombre": f.get("firmante_nombre"),
            "firmante_dni": f.get("firmante_dni"),
            "cargo": f.get("cargo"),
            "fecha": f.get("fecha"),
            "metodo": f.get("metodo"),
            "codigo": f.get("codigo"),
            "sello_ok": sello_ok,
            "contenido_ok": contenido_ok,
            "cadena_ok": cadena_ok,
            "valida": sello_ok and contenido_ok and cadena_ok,
        })
        anterior = f.get("sello") or ""
    return {
        "solicitud_id": sol.id,
        "hash_contenido": actual,
        "firmas": firmas,
        "decisiones_sin_firma": sin_firma,
        "valida": bool(firmas) and all(x["valida"] for x in firmas),
    }
