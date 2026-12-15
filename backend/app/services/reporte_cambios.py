"""Reporte anual de cambios de turno por persona.

Dos fuentes:
- Solicitudes por el sistema: hoja SOLICITUDES, estado APROBADO. Cada
  solicitud cuenta una vez por participante (un intercambio suma a los dos).
- Cambios directos del administrador: hoja CAMBIOS.
  * CAMBIO_POR_OFICIO (desde v14.4): con N° de oficio, DNI y motivo.
  * CAMBIO_MANUAL_MODAL: cambios directos anteriores, sin oficio registrado.
  Se agrupan en un "cambio" por persona + documento + fecha (un oficio que
  cambia 3 dias es 1 cambio de 3 dias). Las filas SOLICITUD_APROBADA de
  CAMBIOS no se cuentan aqui (ya se cuentan desde SOLICITUDES).

Anio: el de la pestana del mes cambiado (columna HOJA); en registros
antiguos sin HOJA, el anio que aparece en la FECHA del registro.
Persona: por DNI; en registros antiguos, por "GRADO NOMBRE" cruzado con el
padron PERSONAL.
"""
from __future__ import annotations

import re
import unicodedata

from app.utils.hojas import parse_hoja
from app.utils.dni import mismo_dni, norm_dni

TIPOS_DIRECTOS = {"CAMBIO_POR_OFICIO": "oficio", "CAMBIO_MANUAL_MODAL": "directo"}
_RE_ANIO = re.compile(r"(20\d{2})")


def _norm(texto) -> str:
    s = unicodedata.normalize("NFKD", str(texto or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.upper().split())


def _col(fila: list, i: int) -> str:
    return str(fila[i]).strip() if len(fila) > i and fila[i] is not None else ""


def indice_padron(filas_padron: list[list]) -> dict:
    """DNI -> datos, y nombre / 'grado nombre' normalizados -> DNI."""
    por_dni, por_nombre = {}, {}
    repetidos = set()
    for f in (filas_padron or [])[1:]:
        dni, grado, nombre, area = _col(f, 0), _col(f, 1), _col(f, 2), _col(f, 3)
        if not dni or not nombre:
            continue
        por_dni[norm_dni(dni)] = {"dni": dni, "grado": grado, "nombre": nombre, "area": area}
        for clave in (_norm(nombre), _norm(f"{grado} {nombre}")):
            if clave in por_nombre and not mismo_dni(por_nombre[clave], dni):
                repetidos.add(clave)  # homonimos: no se puede decidir por nombre
            por_nombre[clave] = dni
    for c in repetidos:
        por_nombre.pop(c, None)
    return {"dni": por_dni, "nombre": por_nombre}


def calcular_cambios(anio: int, solicitudes: list, filas_cambios: list[list], padron: dict) -> list[dict]:
    personas: dict[str, dict] = {}

    def persona(dni: str, nombre: str, grado: str = "", area: str = "") -> dict:
        clave = norm_dni(dni) or f"NOMBRE:{_norm(nombre)}"
        datos = padron["dni"].get(norm_dni(dni), {}) if dni else {}
        return personas.setdefault(clave, {
            "dni": dni, "grado": datos.get("grado", grado), "nombre": datos.get("nombre", nombre),
            "area": datos.get("area", area),
            "solicitudes": 0, "dias_solicitud": 0, "oficios": 0, "dias_oficio": 0,
            "directos": 0, "dias_directo": 0, "detalle": [],
        })

    # 1) Solicitudes aprobadas del anio
    for s in solicitudes:
        if getattr(s, "estado", "") != "APROBADO" or int(getattr(s, "anio", 0) or 0) != anio:
            continue
        for p in s.participantes or []:
            dni = (p.dni or "").strip() or padron["nombre"].get(_norm(p.nombre), "")
            dias = sorted({c.dia for c in p.cambios or []})
            if not dias:
                continue
            reg = persona(dni, p.nombre, area=p.area)
            reg["solicitudes"] += 1
            reg["dias_solicitud"] += len(dias)
            reg["detalle"].append({
                "tipo": "solicitud", "fecha": s.fecha_solicitud or s.creado_en, "hoja": s.hoja,
                "referencia": f"Solicitud #{s.id} · {s.tipo_cambio}", "dias": dias,
                "cambios": [f"{c.turno_actual}→{c.turno_nuevo}" for c in p.cambios or []],
                "motivo": s.motivo,
            })

    # 2) Cambios directos del administrador (agrupados por persona + documento + fecha)
    grupos: dict[tuple, dict] = {}
    for f in (filas_cambios or [])[1:]:
        tipo = TIPOS_DIRECTOS.get(_col(f, 7))
        if not tipo:
            continue
        hoja = _col(f, 9)
        info = parse_hoja(hoja) if hoja else None
        if info:
            anio_reg = info[1]
        else:
            m = _RE_ANIO.search(_col(f, 0))
            anio_reg = int(m.group(1)) if m else None
        if anio_reg != anio:
            continue
        trabajador = _col(f, 3)
        dni = _col(f, 10) or padron["nombre"].get(_norm(trabajador), "")
        fecha = _col(f, 0).split(" ")[0]
        documento = _col(f, 11)
        clave = (norm_dni(dni) or _norm(trabajador), documento, fecha, tipo, hoja)
        g = grupos.setdefault(clave, {
            "dni": dni, "trabajador": trabajador, "area": _col(f, 8), "tipo": tipo, "fecha": fecha,
            "hoja": hoja, "documento": documento, "motivo": _col(f, 12), "responsable": _col(f, 2),
            "dias": set(), "cambios": [],
        })
        try:
            g["dias"].add(int(float(_col(f, 4))))
        except ValueError:
            pass
        g["cambios"].append(f"{_col(f, 5)}→{_col(f, 6)}")
    for g in grupos.values():
        reg = persona(g["dni"], g["trabajador"], area=g["area"])
        dias = sorted(g["dias"])
        if g["tipo"] == "oficio":
            reg["oficios"] += 1
            reg["dias_oficio"] += len(dias)
            ref = g["documento"] or "Oficio"
        else:
            reg["directos"] += 1
            reg["dias_directo"] += len(dias)
            ref = "Cambio directo (sin oficio registrado)"
        reg["detalle"].append({
            "tipo": g["tipo"], "fecha": g["fecha"], "hoja": g["hoja"], "referencia": ref,
            "dias": dias, "cambios": g["cambios"], "motivo": g["motivo"], "responsable": g["responsable"],
        })

    salida = []
    for p in personas.values():
        p["total"] = p["solicitudes"] + p["oficios"] + p["directos"]
        p["total_dias"] = p["dias_solicitud"] + p["dias_oficio"] + p["dias_directo"]
        salida.append(p)
    salida.sort(key=lambda x: (-x["total"], -x["total_dias"], x["nombre"]))
    return salida
