"""Reporte anual de descansos medicos por efectivo.

Se calcula de las celdas DESCANSO MEDICO de las pestanas de los meses del
anio. Para cada persona:
- dias: total de dias con descanso medico.
- episodios: veces que lo saco (dias seguidos = un episodio; continua
  aunque cruce de un mes al siguiente).
- cortos: episodios de 1 o 2 dias.
- junto_a_descanso: episodios que empiezan justo despues o terminan justo
  antes de un FRANCO o FERIADO. OJO: el franco es tan frecuente (~39% de los
  dias) que esto pasa por azar en ~63% de los episodios (medido en 2026).
  Por eso se compara con lo esperable para ESA persona (junto_esperado) y
  solo cuenta como motivo si lo supera claramente.
- revisar: patron a revisar (no es una conclusion): RECURRENCIA, es decir
  3 o mas episodios en el anio; se detalla si son mayormente cortos.

La persona se identifica igual que en el saldo de vacaciones (DNI primero).
"""
from __future__ import annotations

import calendar
from datetime import date, timedelta

from app.services.saldo_vacaciones import COL_PRIMER_DIA, clave_persona
from app.utils.turnos import codigo_de_nombre

DESCANSOS = {"F", "FE"}       # franco y feriado
MIN_EPISODIOS_REVISAR = 3
# "Pegado a franco" solo es motivo con suficientes episodios y si supera por
# mucho lo esperable por azar segun el propio rol de la persona.
MIN_EPISODIOS_JUNTO = 4
MARGEN_JUNTO = 0.30


def _dias_de(anio: int, mes: int, fila: list) -> list[tuple[date, str]]:
    total = calendar.monthrange(anio, mes)[1]
    celdas = (fila[COL_PRIMER_DIA:COL_PRIMER_DIA + total] + [""] * 31)[:total]
    return [(date(anio, mes, d + 1), codigo_de_nombre(c) or "") for d, c in enumerate(celdas)]


def calcular_descansos(meses: dict[int, list[list]], anio: int) -> list[dict]:
    personas: dict[str, dict] = {}
    for mes in sorted(meses):
        for fila in (meses[mes] or [])[1:]:
            if not fila or len(fila) < 3 or not str(fila[2]).strip():
                continue
            p = personas.setdefault(clave_persona(fila), {
                "dni": str(fila[0]).strip(), "grado": "", "nombre": "", "area": "", "dias_rol": {},
            })
            p["grado"] = str(fila[1]).strip() if len(fila) > 1 else p["grado"]
            p["nombre"] = str(fila[2]).strip()
            p["area"] = str(fila[3]).strip() if len(fila) > 3 else p["area"]
            for f, c in _dias_de(anio, mes, fila):
                p["dias_rol"][f] = c

    salida = []
    for p in personas.values():
        dias_rol: dict[date, str] = p.pop("dias_rol")
        episodios = []
        actual = None
        for f in sorted(dias_rol):
            if dias_rol[f] == "DM":
                if actual and actual["fin"] + timedelta(days=1) == f:
                    actual["fin"] = f
                else:
                    actual = {"inicio": f, "fin": f}
                    episodios.append(actual)
        detalle = []
        for e in episodios:
            antes = dias_rol.get(e["inicio"] - timedelta(days=1), "")
            despues = dias_rol.get(e["fin"] + timedelta(days=1), "")
            dias = (e["fin"] - e["inicio"]).days + 1
            detalle.append({
                "inicio": e["inicio"].isoformat(), "fin": e["fin"].isoformat(), "dias": dias,
                "corto": dias <= 2,
                "junto_a_descanso": antes in DESCANSOS or despues in DESCANSOS,
                "dia_semana_inicio": e["inicio"].weekday(),  # 0 = lunes
            })
        total = sum(d["dias"] for d in detalle)
        if not total:
            continue
        n = len(detalle)
        cortos = sum(d["corto"] for d in detalle)
        juntos = sum(d["junto_a_descanso"] for d in detalle)
        # Probabilidad por azar de tocar un franco/feriado (antes o despues),
        # segun la proporcion de francos en el rol de esta persona.
        otros = [c for c in dias_rol.values() if c and c != "DM"]
        prop = (sum(c in DESCANSOS for c in otros) / len(otros)) if otros else 0
        esperado = 1 - (1 - prop) ** 2
        por_mes: dict[int, int] = {}
        for d in detalle:
            f = date.fromisoformat(d["inicio"])
            while f <= date.fromisoformat(d["fin"]):
                por_mes[f.month] = por_mes.get(f.month, 0) + 1
                f += timedelta(days=1)
        motivos = []
        if n >= MIN_EPISODIOS_REVISAR:
            motivos.append(f"{n} episodios en el año (recurrente)")
            if cortos * 2 >= n:
                motivos.append(f"{cortos} de {n} son de 1-2 días")
        if n >= MIN_EPISODIOS_JUNTO and juntos / n >= esperado + MARGEN_JUNTO:
            motivos.append(f"{juntos} de {n} pegados a franco o feriado (por azar se esperaría {esperado:.0%})")
        salida.append({
            **p,
            "dias": total, "episodios": n, "cortos": cortos, "junto_a_descanso": juntos,
            "promedio": round(total / n, 1), "por_mes": por_mes, "detalle": detalle,
            "junto_esperado": round(esperado, 2),
            "revisar": bool(motivos), "motivos": motivos,
        })
    salida.sort(key=lambda x: (-x["dias"], -x["episodios"], x["nombre"]))
    return salida
