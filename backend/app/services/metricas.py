"""Metricas del anio para el panel del administrador.

Junta en un solo calculo lo que ya miden los reportes, con sus mismas reglas:
- Descansos medicos: hoja DESCANSOS_MEDICOS. Cuentan en el mes en que EMPIEZAN
  (como el ranking de medicos: un periodo que cruza de mes no se cuenta dos veces).
- Exoneraciones: hoja EXONERACIONES (no anuladas), en el mes en que empiezan.
- Cambios de turno: SOLO las solicitudes aprobadas (oficios y cambios
  directos del administrador se cuentan aparte), en el mes de la pestana cambiada.
- Solicitudes: todas las del anio (por el mes de la pestana), para el embudo
  y el tiempo de resolucion.

Funcion pura (sin red): recibe las filas ya leidas. Asi se prueba sola.
"""
from __future__ import annotations

import unicodedata
from datetime import date, datetime

from app.services.ranking_medicos import ranking
from app.utils.hojas import parse_hoja

DIAS_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
# Rangos de duracion de un descanso (dias) para ver si predominan los cortos.
DURACIONES = [("1-2 días", 1, 2), ("3-5 días", 3, 5), ("6-10 días", 6, 10), ("11-30 días", 11, 30), ("Más de 30", 31, 10**6)]
TOP = 15


def _clave(texto) -> str:
    s = unicodedata.normalize("NFKD", str(texto or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.upper().split())


def _int(v) -> int:
    try:
        return max(0, int(float(str(v).strip())))
    except (TypeError, ValueError):
        return 0


def _fecha(v):
    """ISO ('2026-10-14...') o el formato de la hoja CAMBIOS ('14/10/2026')."""
    t = str(v or "").strip()
    try:
        return date.fromisoformat(t[:10])
    except ValueError:
        pass
    try:
        d, m, a = (int(x) for x in t.split(" ")[0].split("/"))
        return date(a, m, d)
    except (ValueError, TypeError):
        return None


def _momento(v):
    try:
        return datetime.fromisoformat(str(v or "").strip())
    except ValueError:
        return None


def _persona(dni, nombre) -> str:
    d = "".join(ch for ch in str(dni or "") if ch.isdigit()).lstrip("0")
    return f"DNI:{d}" if d else f"N:{_clave(nombre)}"


def _diagnosticos(texto) -> list[tuple[str, str]]:
    """'J45.9 - Asma | M54.5 - Lumbago' -> [('J45.9','Asma'), ('M54.5','Lumbago')]."""
    out = []
    for parte in str(texto or "").split("|"):
        t = " ".join(parte.split())
        if not t:
            continue
        cod, _, desc = t.partition(" - ")
        cod = cod.strip().upper()
        # Solo codigos con forma CIE-10 (letra + digitos); texto libre antiguo no cuenta.
        if len(cod) >= 3 and cod[0].isalpha() and cod[1:3].isdigit():
            out.append((cod, desc.strip()))
    return out


def descansos_de(filas: list, anio: int) -> list[dict]:
    """Filas de DESCANSOS_MEDICOS que empiezan en `anio` (columnas en ranking_medicos)."""
    out = []
    for r in (filas or [])[1:]:
        def v(i):
            return str(r[i]).strip() if len(r) > i and r[i] is not None else ""
        inicio = _fecha(v(7))
        if not inicio or inicio.year != anio:
            continue
        out.append({
            "nombre": v(1), "grado": v(2), "dni": v(3), "area": v(4) or "Sin área",
            "medico": v(5), "medico_especialidad": v(6), "desde": inicio.isoformat(),
            "inicio": inicio, "dias": _int(v(9)), "diagnostico": v(10),
        })
    return out


def calcular(anio: int, filas_descansos: list, exoneraciones: list[dict],
             solicitudes: list, cambios_personas: list[dict]) -> dict:
    descansos = descansos_de(filas_descansos, anio)
    exos = []
    for e in exoneraciones or []:
        ini = _fecha(e.get("desde"))
        if ini and ini.year == anio:
            exos.append({**e, "inicio": ini, "area": e.get("area") or "Sin área"})

    meses = [{
        "mes": m, "descansos": 0, "dias_descanso": 0, "personas_descanso": set(),
        "exoneraciones": 0, "dias_exoneracion": 0, "personas_exoneracion": set(),
        "cambios_solicitud": 0, "cambios_oficio": 0, "cambios_directo": 0,
        "solicitudes": 0,
    } for m in range(1, 13)]

    # ---------- Descansos ----------
    por_dia_semana = [0] * 7
    duraciones = [0] * len(DURACIONES)
    personas: dict = {}

    def ficha(dni, nombre, grado="", area=""):
        k = _persona(dni, nombre)
        p = personas.setdefault(k, {"nombre": nombre, "grado": grado, "area": area,
                                     "descansos": 0, "dias_descanso": 0, "exoneraciones": 0,
                                     "dias_exoneracion": 0, "cambios": 0})
        p["grado"] = p["grado"] or grado
        p["area"] = p["area"] or area
        return p

    areas: dict = {}

    def area(nombre):
        k = _clave(nombre) or "SIN AREA"
        return areas.setdefault(k, {"area": nombre or "Sin área", "descansos": 0, "dias_descanso": 0,
                                    "exoneraciones": 0, "dias_exoneracion": 0, "cambios": 0,
                                    "personas_descanso": set()})

    especialidades: dict = {}
    diagnosticos: dict = {}

    def diag(cod, desc):
        return diagnosticos.setdefault(cod, {"codigo": cod, "descripcion": desc, "descansos": 0, "exoneraciones": 0})

    for d in descansos:
        m = meses[d["inicio"].month - 1]
        m["descansos"] += 1
        m["dias_descanso"] += d["dias"]
        m["personas_descanso"].add(_persona(d["dni"], d["nombre"]))
        por_dia_semana[d["inicio"].weekday()] += 1
        for i, (_, lo, hi) in enumerate(DURACIONES):
            if lo <= max(d["dias"], 1) <= hi:
                duraciones[i] += 1
                break
        p = ficha(d["dni"], d["nombre"], d["grado"], d["area"])
        p["descansos"] += 1
        p["dias_descanso"] += d["dias"]
        a = area(d["area"])
        a["descansos"] += 1
        a["dias_descanso"] += d["dias"]
        a["personas_descanso"].add(_persona(d["dni"], d["nombre"]))
        esp = (d["medico_especialidad"] or "").strip() or "Sin especialidad registrada"
        e = especialidades.setdefault(_clave(esp), {"especialidad": esp, "descansos": 0, "dias_descanso": 0, "exoneraciones": 0})
        e["descansos"] += 1
        e["dias_descanso"] += d["dias"]
        for cod, desc in _diagnosticos(d["diagnostico"]):
            diag(cod, desc)["descansos"] += 1

    # ---------- Exoneraciones ----------
    for x in exos:
        m = meses[x["inicio"].month - 1]
        m["exoneraciones"] += 1
        m["dias_exoneracion"] += _int(x.get("dias"))
        m["personas_exoneracion"].add(_persona(x.get("dni"), x.get("nombre")))
        p = ficha(x.get("dni"), x.get("nombre", ""), x.get("grado", ""), x["area"])
        p["exoneraciones"] += 1
        p["dias_exoneracion"] += _int(x.get("dias"))
        a = area(x["area"])
        a["exoneraciones"] += 1
        a["dias_exoneracion"] += _int(x.get("dias"))
        esp = (x.get("medico_especialidad") or "").strip() or "Sin especialidad registrada"
        especialidades.setdefault(_clave(esp), {"especialidad": esp, "descansos": 0, "dias_descanso": 0, "exoneraciones": 0})["exoneraciones"] += 1
        for cod, desc in _diagnosticos(x.get("cie10")):
            diag(cod, desc)["exoneraciones"] += 1

    # ---------- Cambios de turno (reporte anual) ----------
    campo = {"solicitud": "cambios_solicitud", "oficio": "cambios_oficio", "directo": "cambios_directo"}
    for per in cambios_personas or []:
        p = ficha(per.get("dni"), per.get("nombre", ""), per.get("grado", ""), per.get("area", ""))
        for det in per.get("detalle") or []:
            info = parse_hoja(det.get("hoja")) if det.get("hoja") else None
            f = _fecha(det.get("fecha"))
            mes = info[0] if info and info[1] == anio else (f.month if f else None)
            if not mes:
                continue  # sin pestana ni fecha legible: no se inventa un mes
            tipo = campo.get(det.get("tipo"), "cambios_directo")
            meses[mes - 1][tipo] += 1
            # Solo la solicitud aprobada es un cambio de turno: oficios y
            # ediciones directas del administrador se informan aparte.
            if tipo == "cambios_solicitud":
                p["cambios"] += 1
                area(per.get("area", ""))["cambios"] += 1

    # ---------- Solicitudes: embudo y tiempos ----------
    estados = {"APROBADO": 0, "DESAPROBADO": 0, "VENCIDA": 0, "CANCELADO": 0, "PENDIENTE": 0}
    tipos = {"Cambio individual": 0, "Intercambio": 0}
    horas = []
    for s in solicitudes or []:
        if int(getattr(s, "anio", 0) or 0) != anio:
            continue
        mes = int(getattr(s, "mes", 0) or 0)
        if 1 <= mes <= 12:
            meses[mes - 1]["solicitudes"] += 1
        historial = getattr(s, "historial", None) or []
        estado = s.estado
        if estado == "DESAPROBADO" and any(h.get("aprobador_nombre") == "Sistema" for h in historial):
            estado = "VENCIDA"
        estados[estado] = estados.get(estado, 0) + 1
        tipos["Intercambio" if "INTERCAMBIO" in str(s.tipo_cambio or "").upper() else "Cambio individual"] += 1
        if s.estado in ("APROBADO", "DESAPROBADO"):
            ini = _momento(s.creado_en or s.fecha_solicitud)
            fin = max((m for m in (_momento(h.get("fecha")) for h in historial) if m), default=None)
            if ini and fin and fin >= ini and estado != "VENCIDA":
                horas.append((fin - ini).total_seconds() / 3600)

    # Las vencidas tambien son "no aprobadas": nadie decidio a tiempo.
    decididas = estados["APROBADO"] + estados["DESAPROBADO"] + estados["VENCIDA"]
    total_sol = sum(estados.values())

    # ---------- Salida ----------
    for m in meses:
        for k in ("personas_descanso", "personas_exoneracion"):
            m[k] = len(m[k])
        m["cambios"] = m["cambios_solicitud"]
    lista_areas = []
    for a in areas.values():
        a["personas_descanso"] = len(a["personas_descanso"])
        lista_areas.append(a)

    personas_desc = {_persona(d["dni"], d["nombre"]) for d in descansos}
    personas_exo = {_persona(x.get("dni"), x.get("nombre")) for x in exos}
    dias_desc = sum(d["dias"] for d in descansos)
    pico = max(meses, key=lambda m: m["descansos"]) if descansos else None

    return {
        "anio": anio,
        "kpis": {
            "descansos": len(descansos),
            "personas_descanso": len(personas_desc),
            "dias_descanso": dias_desc,
            "promedio_dias_descanso": round(dias_desc / len(descansos), 1) if descansos else 0,
            "mes_pico_descansos": pico["mes"] if pico else None,
            "exoneraciones": len(exos),
            "personas_exoneracion": len(personas_exo),
            "dias_exoneracion": sum(_int(x.get("dias")) for x in exos),
            "cambios": sum(m["cambios"] for m in meses),
            "solicitudes": total_sol,
            "tasa_aprobacion": round(100 * estados["APROBADO"] / decididas) if decididas else None,
            # Mediana (no promedio): una solicitud olvidada no distorsiona el valor.
            "horas_resolucion": round(sorted(horas)[len(horas) // 2], 1) if horas else None,
            "solicitudes_resueltas": len(horas),
        },
        "por_mes": meses,
        "por_dia_semana": [{"dia": DIAS_SEMANA[i], "descansos": n} for i, n in enumerate(por_dia_semana)],
        "duraciones": [{"rango": DURACIONES[i][0], "descansos": n} for i, n in enumerate(duraciones)],
        "solicitudes": {
            "por_estado": [{"estado": k, "total": v} for k, v in estados.items()],
            "por_tipo": [{"tipo": k, "total": v} for k, v in tipos.items()],
        },
        "medicos": ranking(descansos, exos, anio)[:TOP],
        "especialidades": sorted(especialidades.values(), key=lambda e: (-e["descansos"], -e["exoneraciones"], e["especialidad"]))[:TOP],
        "diagnosticos": sorted(diagnosticos.values(), key=lambda d: (-(d["descansos"] + d["exoneraciones"]), d["codigo"]))[:TOP],
        "areas": sorted(lista_areas, key=lambda a: (-a["dias_descanso"], -a["exoneraciones"], -a["cambios"], a["area"])),
        "personal": sorted((p for p in personas.values() if p["descansos"] or p["exoneraciones"]),
                           key=lambda p: (-p["dias_descanso"], -p["descansos"], -p["exoneraciones"], p["nombre"]))[:TOP],
    }
