"""Saldo anual de vacaciones por efectivo.

Regla (confirmada con el usuario, 2026-12-14):
- Cada efectivo tiene 30 dias de vacaciones por ANIO.
- Descuentan las celdas VACACIONES y PERMISO A CUENTA DE VACACIONES (PCV).
- Se cuentan de las pestanas de los meses del anio (enero a diciembre); los
  meses que aun no existen cuentan 0.

La persona se identifica por DNI (columna A); si la fila no tiene DNI, por
nombre normalizado. Grado, nombre y area salen del mes mas reciente en que
aparece (el area puede cambiar durante el anio).
"""
from __future__ import annotations

import re
import unicodedata

from app.utils.turnos import codigo_de_nombre
from app.utils.dni import mismo_dni, norm_dni

CUPO_ANUAL = 30
CODIGOS_QUE_DESCUENTAN = ("V", "PCV")
COL_PRIMER_DIA = 5  # columna F = dia 1


def _clave_nombre(texto) -> str:
    s = unicodedata.normalize("NFKD", str(texto or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.upper().split())


def clave_persona(fila: list) -> str:
    dni = norm_dni(fila[0] if len(fila) > 0 else "")
    if dni:
        return f"DNI:{dni}"  # sin ceros a la izquierda: misma persona en todos los meses
    return f"NOMBRE:{_clave_nombre(fila[2] if len(fila) > 2 else '')}"


def calcular_saldos(meses: dict[int, list[list]], cupo: int = CUPO_ANUAL) -> list[dict]:
    """meses: {numero_de_mes: filas de la pestana (con encabezado)}.

    Devuelve una entrada por persona con usados, restantes y detalle por mes.
    """
    personas: dict[str, dict] = {}
    for mes in sorted(meses):
        filas = meses[mes] or []
        for fila in filas[1:]:
            if not fila or len(fila) < 3 or not str(fila[2]).strip():
                continue
            clave = clave_persona(fila)
            p = personas.setdefault(clave, {
                "dni": str(fila[0]).strip(), "grado": "", "nombre": "", "area": "",
                "usados": 0, "vacaciones": 0, "pcv": 0, "por_mes": {},
            })
            # Datos del mes mas reciente (se recorre en orden)
            p["grado"] = str(fila[1]).strip() if len(fila) > 1 else p["grado"]
            p["nombre"] = str(fila[2]).strip()
            p["area"] = str(fila[3]).strip() if len(fila) > 3 else p["area"]
            v = pcv = 0
            for celda in fila[COL_PRIMER_DIA:COL_PRIMER_DIA + 31]:
                codigo = codigo_de_nombre(celda)
                if codigo == "V":
                    v += 1
                elif codigo == "PCV":
                    pcv += 1
            if v or pcv:
                p["por_mes"][mes] = v + pcv
                p["vacaciones"] += v
                p["pcv"] += pcv
                p["usados"] += v + pcv

    salida = []
    for p in personas.values():
        p["cupo"] = cupo
        p["restantes"] = cupo - p["usados"]
        p["excedido"] = p["usados"] > cupo
        salida.append(p)
    salida.sort(key=lambda x: (x["area"], x["nombre"]))
    return salida


_RE_DNI = re.compile(r"^[0-9A-Za-z]{6,12}$")


def parece_dni(texto) -> bool:
    """DNI o carnet de extranjeria: 6-12 letras/numeros que INCLUYEN numeros.

    En varias cuentas el campo dni guarda el usuario de ingreso
    ('vizcarrazorrilla'): no es un DNI y no debe compararse como tal.
    """
    t = str(texto or "").strip()
    return bool(_RE_DNI.match(t)) and any(c.isdigit() for c in t)


def dni_de_usuario(user) -> str:
    """DNI de la cuenta (campo dni o usuario de ingreso) solo si parece DNI."""
    for valor in (getattr(user, "dni", ""), getattr(user, "usuario", "")):
        if parece_dni(valor):
            return str(valor).strip()
    return ""


def es_propia(persona: dict, dni: str, nombre: str) -> bool:
    """La fila es del usuario: por DNI; por nombre solo si falta un DNI."""
    dni = (dni or "").strip()
    if dni and persona.get("dni"):
        return mismo_dni(persona["dni"], dni)
    return bool(nombre) and _clave_nombre(persona.get("nombre")) == _clave_nombre(nombre)


def filtrar_por_permiso(personas: list[dict], roles: list[int], areas: list[str],
                        dni: str, nombre: str,
                        areas_consulta: list[str] | None = None) -> list[dict]:
    """Administrador y visualizador: todos. Jefes: sus areas (y su propia
    fila). Resto: solo su propia fila. A cualquiera se le suman sus areas
    de consulta (solo lectura): verlas no le da permiso de editar ni aprobar."""
    roles = roles or []
    if 4 in roles or 6 in roles:
        return personas
    visibles = {_clave_nombre(a) for a in (areas_consulta or []) if a}
    if any(r in roles for r in (1, 2, 3)):
        visibles |= {_clave_nombre(a) for a in (areas or []) if a}
    return [p for p in personas
            if _clave_nombre(p["area"]) in visibles or es_propia(p, dni, nombre)]
