"""Estadistica anual por medico: descansos medicos y exoneraciones que otorgo.

Fuentes:
- DESCANSOS_MEDICOS (constancia de cada descanso registrado desde el panel):
  A fecha_registro | B personal_nombre | C grado | D dni | E area
  F medico_nombre | G especialidad | H fecha_inicio | I fecha_fin (retorno)
  J dias_descanso | ...
- EXONERACIONES (ver exoneracion_service).

Cada registro cuenta en el anio en que EMPIEZA (asi un periodo que cruza de
diciembre a enero no se cuenta dos veces).
"""
import unicodedata


def _clave(texto) -> str:
    s = unicodedata.normalize("NFKD", str(texto or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.upper().split())


def _int(v) -> int:
    try:
        return max(0, int(float(str(v).strip())))
    except (TypeError, ValueError):
        return 0


def descansos_del_anio(filas: list, anio: int) -> list[dict]:
    out = []
    for r in (filas or [])[1:]:
        def v(i):
            return str(r[i]).strip() if len(r) > i and r[i] is not None else ""
        inicio = v(7)[:10]
        if not inicio.startswith(f"{anio}-"):
            continue
        out.append({
            "nombre": v(1), "grado": v(2), "dni": v(3), "area": v(4),
            "medico": v(5), "medico_especialidad": v(6),
            "desde": inicio, "dias": _int(v(9)),
        })
    return out


def ranking(descansos: list[dict], exoneraciones: list[dict], anio: int) -> list[dict]:
    """[{medico, especialidad, descansos, dias_descanso, exoneraciones,
    dias_exoneracion, total}] ordenado de mas a menos registros."""
    mapa: dict[str, dict] = {}

    def fila(nombre, esp):
        k = _clave(nombre) or "SIN MEDICO REGISTRADO"
        m = mapa.get(k)
        if not m:
            m = mapa[k] = {
                "medico": str(nombre or "").strip() or "Sin médico registrado",
                "especialidad": str(esp or "").strip(),
                "descansos": 0, "dias_descanso": 0,
                "exoneraciones": 0, "dias_exoneracion": 0,
            }
        if esp and not m["especialidad"]:
            m["especialidad"] = str(esp).strip()
        return m

    for d in descansos:
        m = fila(d.get("medico"), d.get("medico_especialidad"))
        m["descansos"] += 1
        m["dias_descanso"] += _int(d.get("dias"))
    for e in exoneraciones:
        if not str(e.get("desde", "")).startswith(f"{anio}-"):
            continue
        m = fila(e.get("medico"), e.get("medico_especialidad"))
        m["exoneraciones"] += 1
        m["dias_exoneracion"] += _int(e.get("dias"))

    out = list(mapa.values())
    for m in out:
        m["total"] = m["descansos"] + m["exoneraciones"]
    out.sort(key=lambda m: (-m["total"], -(m["dias_descanso"] + m["dias_exoneracion"]), m["medico"]))
    return out
