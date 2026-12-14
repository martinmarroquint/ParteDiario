"""Turnos: la FUENTE DE VERDAD es la hoja BD del libro de Google Sheets.

La pestana BD (columna A = HORARIOS, columna B = HORAS) define que turnos
existen, el texto EXACTO que va en la celda y sus horas. Las celdas de los
meses se validan contra esa lista. Para agregar, quitar o renombrar un
turno se edita BD; el sistema lo toma solo (GET /roles/turnos).

Este modulo solo agrega lo que BD no tiene:
- codigo: abreviatura que usa la interfaz ('M', 'PD', 'CD'...).
- color / texto: colores de la celda en la interfaz.
- alias: textos antiguos del mismo turno (para reconocer datos viejos).
Ademas sirve de RESPALDO si la hoja no responde; por eso nombre y horas se
mantienen iguales a BD (verificado contra la hoja el 2026-12-14).

Nota: rol_servicio.py tiene tablas propias (codigos numericos y horarios de
entrada/salida) que replican formulas de la plantilla del rol de servicio;
no son el catalogo y no se generan desde aqui.
"""
from __future__ import annotations

import unicodedata

# (codigo, nombre, horas, color, texto, alias)
_CATALOGO: tuple[tuple[str, str, int, str, str, tuple[str, ...]], ...] = (
    ("M",    "MAÑANA",                             6,  "#C6F6D5", "#22543D", ()),
    ("T",    "TARDE",                              6,  "#FEFCBF", "#744210", ()),
    ("F",    "FRANCO",                             0,  "#FED7D7", "#9B2C2C", ()),
    ("MT",   "12 HRS M",                           12, "#BEE3F8", "#2A4365", ()),
    ("N",    "12 HRS N",                           12, "#C3D9FF", "#1A365D", ()),
    ("FE",   "FERIADO",                            0,  "#FED7D7", "#44337A", ()),
    ("V",    "VACACIONES",                         0,  "#FF0000", "#FFFFFF", ()),
    ("FS",   "FALTO AL SERVICIO",                  0,  "#FEEBC8", "#7B341E", ()),
    ("LG",   "LICENCIA DE GRAVIDEZ",               0,  "#FED7E2", "#702459", ()),
    ("DM",   "DESCANSO MEDICO",                    0,  "#D08AFF", "#FFFFFF", ()),
    ("L12",  "LEY 12633",                          0,  "#C6F6D5", "#22543D", ()),
    ("H",    "HOSPITALIZADO",                      0,  "#FEEBC8", "#7B341E", ()),
    ("C",    "COMISION",                           0,  "#BEE3F8", "#2A4365", ()),
    ("PR",   "PERMISO DE RADIACION",               0,  "#E9D8FD", "#44337A", ()),
    ("AVC",  "ADAPTACION A LA VIDA CIVIL",         0,  "#FED7E2", "#702459", ()),
    ("LEGF", "LICENCIA POR ENFERMEDA GRAVE DE FAMILIAR", 0, "#FECACA", "#991B1B",
     ("LICENCIA ENFERMEDAD GRAVE FAMILIAR",)),
    ("PCV",  "PERMISO A CUENTA DE VACACIONES",     0,  "#BEE3F8", "#2A4365", ()),
    ("RL",   "REFERIDO A LIMA",                    0,  "#E9D8FD", "#44337A", ()),
    ("SL",   "SOMETIDO A LEY",                     0,  "#FED7D7", "#9B2C2C", ()),
    ("24",   "24 X 48",                            24, "#C3D9FF", "#1A365D", ()),
    ("SC",   "SERVICIO CONTINUO",                  24, "#FFD129", "#22543D", ()),
    ("EXT",  "EXTERNO",                            0,  "#E2E8F0", "#2D3748", ()),
    ("🎂",   "CUMPLEAÑOS 🥳🥳🥳🥳",                  6,  "#FFFFFF", "#E53E3E",
     ("CUMPLEAÑOS 🥳", "CUMPLEAÑOS", "CUMPLEANOS")),
    ("R",    "RETEN",                              6,  "#FEEBC8", "#7B341E", ()),
    ("S",    "SERVICIO",                           24, "#C3D9FF", "#1A365D", ()),
    ("M/N",  "MAÑANA - 12 HRS N",                  18, "#BEE3F8", "#2A4365", ()),
    ("T/N",  "TARDE - 12 HRS N",                   18, "#FEFCBF", "#744210", ()),
    ("ADM",  "ADMINISTRATIVO",                     8,  "#E2E8F0", "#2D3748", ()),
    ("LFC",  "LICENCIA POR FALLECIMIENTO DE CONYUGUE", 0, "#FED7D7", "#9B2C2C",
     ("LICENCIA FALLECIMIENTO CONYUGUE",)),
    ("PP",   "PAPELETA DE PERMISO",                0,  "#C6F6D5", "#22543D", ()),
    ("COU",  "CAMBIADO OTRA UNIDAD",               0,  "#E2E8F0", "#2D3748", ()),
    ("24M",  "24 HRS MTN",                         24, "#C3D9FF", "#1A365D", ()),
    ("LP",   "LICENCIA POR PATERNIDAD",            0,  "#BEE3F8", "#2A4365", ()),
    ("PD",   "OFICIAL DE PERMANENCIA (DIURNO)",    12, "#C6F6D5", "#22543D", ()),
    ("PN",   "OFICIAL DE PERMANENCIA (NOCTURNO)",  12, "#C3D9FF", "#1A365D", ()),
    ("PM",   "OFICIAL DE PERMANENCIA (MAÑANA)",    6,  "#C6F6D5", "#22543D", ()),
    ("PT",   "OFICIAL DE PERMANENCIA (TARDE)",     6,  "#FEFCBF", "#744210", ()),
    ("CD",   "CLASE DE DIA",                       12, "#BEE3F8", "#2A4365", ()),
)

COLOR_DESCONOCIDO = {"color": "#E2E8F0", "texto": "#2D3748"}


def _clave(texto) -> str:
    """Mayusculas, sin tildes y espacios simples (para comparar nombres)."""
    s = unicodedata.normalize("NFKD", str(texto or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.upper().split())


def _sin_emojis(texto: str) -> str:
    return str(texto or "").replace("🥳", "").replace("🎂", "").strip()


# codigo -> nombre exacto de la hoja
TURNO_NOMBRE: dict[str, str] = {c: n for c, n, *_ in _CATALOGO}

# nombre (o alias) normalizado -> codigo
_NOMBRE_A_CODIGO: dict[str, str] = {}
for _c, _n, _h, _col, _tx, _alias in _CATALOGO:
    for _txt in (_n, *_alias):
        _NOMBRE_A_CODIGO[_clave(_txt)] = _c


def catalogo() -> list[dict]:
    """Catalogo completo (copia), con colores."""
    return [
        {"codigo": c, "nombre": n, "horas": h, "color": col, "texto": tx}
        for c, n, h, col, tx, _ in _CATALOGO
    ]


def codigo_de_nombre(nombre) -> str | None:
    """'MAÑANA' / 'Mañana' / alias -> 'M'. None si no es un turno conocido."""
    clave = _clave(nombre)
    if not clave:
        return None
    if clave in _NOMBRE_A_CODIGO:
        return _NOMBRE_A_CODIGO[clave]
    sin = _clave(_sin_emojis(nombre))
    if "CUMPLEANOS" in sin:
        return "🎂"
    return _NOMBRE_A_CODIGO.get(sin)


def nombre_de_codigo(codigo) -> str | None:
    """'M' -> 'MAÑANA'. None si el codigo no existe."""
    return TURNO_NOMBRE.get(str(codigo or "").strip().upper()) or TURNO_NOMBRE.get(str(codigo or "").strip())


def colores(codigo) -> dict:
    """Colores de la celda para un codigo (gris si es desconocido)."""
    for c, _n, _h, col, tx, _ in _CATALOGO:
        if c == codigo:
            return {"color": col, "texto": tx}
    return dict(COLOR_DESCONOCIDO)


def turnos_desde_bd(filas: list) -> list[dict]:
    """Turnos vigentes a partir de la pestana BD (A = nombre, B = horas).

    BD manda: solo existen los turnos que estan en la hoja, con su texto y
    horas tal cual. Este modulo aporta codigo y colores; un turno nuevo que
    aun no tenga codigo aqui recibe uno generado y color gris.
    """
    turnos: list[dict] = []
    usados: set[str] = set()
    for fila in filas or []:
        if not fila or not str(fila[0]).strip():
            continue
        nombre = str(fila[0]).strip()
        try:
            horas = int(str(fila[1]).strip()) if len(fila) > 1 else 0
        except (ValueError, TypeError):
            horas = 0
        codigo = codigo_de_nombre(nombre)
        if codigo and codigo in usados:
            continue  # el mismo turno escrito dos veces
        if not codigo:
            base = nombre[:3].upper()
            codigo, n = base, 2
            while codigo in usados or codigo in TURNO_NOMBRE:
                codigo, n = f"{base}{n}", n + 1
        usados.add(codigo)
        turnos.append({"codigo": codigo, "nombre": nombre, "horas": horas, **colores(codigo)})
    return turnos


def texto_vigente(nombre, nombres_bd) -> str | None:
    """Texto EXACTO de BD para un turno ('Mañana' -> 'MAÑANA').

    None si el turno no esta en BD (no es un turno valido hoy).
    """
    clave = _clave(nombre)
    codigo = codigo_de_nombre(nombre)
    for n in nombres_bd or []:
        if _clave(n) == clave or (codigo is not None and codigo_de_nombre(n) == codigo):
            return str(n).strip()
    return None
