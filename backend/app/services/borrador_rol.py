"""Borrador del rol de un mes, por area, a partir de los meses anteriores.

Analisis de jul-dic 2026 (277 personas, ~40 mil celdas):
- La "mezcla" de turnos de cada persona se repite ~91% de un mes a otro,
  pero el DIA exacto cambia: el acierto por celda ronda 59% (75% en el
  personal mas regular). Por eso esto es un BORRADOR para revisar, no un
  llenado automatico.

Para cada persona se prueban tres formas de continuar su patron y se elige
la que mejor predijo el mes anterior a partir del previo (sin mirar el mes
que se sugiere):
- semanal: el turno mas comun de cada dia de la semana.
- ciclo:   la rotacion (periodo 2-14 dias) continua donde quedo.
- copia:   el mismo dia del mes anterior.

Solo se sugieren celdas VACIAS del mes destino (nunca se pisan vacaciones,
descansos ni turnos ya cargados) y nunca se sugieren ausencias ni feriados.
"""
from __future__ import annotations

import calendar
import collections
import unicodedata
from datetime import date

from app.services.saldo_vacaciones import COL_PRIMER_DIA
from app.utils.turnos import codigo_de_nombre
from app.utils.dni import norm_dni

# No se aprenden ni se sugieren: ausencias (no son patron) y feriados.
NO_PATRON = {"V", "DM", "PCV", "LG", "L12", "H", "C", "PR", "AVC", "LEGF", "RL",
             "SL", "EXT", "LFC", "PP", "COU", "LP", "FS", "🎂", "FE"}
CONFIANZA_ALTA = 0.80
CONFIANZA_MEDIA = 0.60


def _norm(texto) -> str:
    s = unicodedata.normalize("NFKD", str(texto or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.upper().split())


def _codigos(fila: list, n: int) -> list[str]:
    celdas = (fila[COL_PRIMER_DIA:COL_PRIMER_DIA + n] + [""] * 31)[:n]
    return [codigo_de_nombre(c) or ("" if not str(c).strip() else "?") for c in celdas]


def _util(c) -> bool:
    return bool(c) and c != "?" and c not in NO_PATRON


# ---------------------------------------------------------------- modelos
def pred_semanal(anio_p: int, mes_p: int, prev: list, anio: int, mes: int, n: int) -> list:
    por = collections.defaultdict(collections.Counter)
    for i, c in enumerate(prev):
        if _util(c):
            por[date(anio_p, mes_p, i + 1).weekday()][c] += 1
    out = []
    for d in range(1, n + 1):
        cnt = por[date(anio, mes, d).weekday()]
        out.append(cnt.most_common(1)[0][0] if cnt else None)
    return out


def _mejor_periodo(seq: list):
    mejor, periodo = -1.0, None
    for p in range(2, 15):
        pares = [(seq[i], seq[i + p]) for i in range(len(seq) - p) if _util(seq[i]) and _util(seq[i + p])]
        if len(pares) < 8:
            continue
        acc = sum(a == b for a, b in pares) / len(pares)
        if acc > mejor + 0.02:
            mejor, periodo = acc, p
    return periodo


def pred_ciclo(prev: list, n: int, prev2: list | None = None) -> list:
    seq = (prev2 or []) + prev
    p = _mejor_periodo(seq)
    if not p:
        return [None] * n
    total = seq + [None] * n
    out = []
    for d in range(n):
        idx = len(seq) + d
        k, v = idx - p, None
        while k >= 0:
            if _util(total[k]):
                v = total[k]
                break
            k -= p
        total[idx] = v
        out.append(v)
    return out


def pred_copia(prev: list, n: int) -> list:
    return [(prev[d] if d < len(prev) and _util(prev[d]) else None) for d in range(n)]


def acierto(pred: list, real: list) -> tuple[int, int]:
    ok = tot = 0
    for p, r in zip(pred, real):
        if _util(r):
            tot += 1
            ok += p == r
    return ok, tot


def _predicciones(anio_p, mes_p, prev, prev2_info, anio, mes, n):
    """{modelo: prediccion} para el mes (anio, mes) desde el mes anterior."""
    prev2 = prev2_info[2] if prev2_info else None
    return {
        "semanal": pred_semanal(anio_p, mes_p, prev, anio, mes, n),
        "ciclo": pred_ciclo(prev, n, prev2),
        "copia": pred_copia(prev, n),
    }


def nivel(confianza) -> str:
    if confianza is None:
        return "media"
    return "alta" if confianza >= CONFIANZA_ALTA else "media" if confianza >= CONFIANZA_MEDIA else "revisar"


def generar_borrador(destino: tuple[int, int, list], anterior: tuple[int, int, list],
                     anterior2: tuple[int, int, list] | None, area: str) -> list[dict]:
    """destino/anterior/anterior2: (anio, mes, filas de la pestana).

    Devuelve una entrada por persona del area (en el mes destino) con las
    sugerencias {dia: codigo} solo para sus celdas vacias.
    """
    anio, mes, filas = destino
    n = calendar.monthrange(anio, mes)[1]
    a_p, m_p, filas_p = anterior
    n_p = calendar.monthrange(a_p, m_p)[1]
    por_dni_p = {norm_dni(f[0]): f for f in filas_p[1:] if f and str(f[0]).strip()}
    por_dni_p2 = {}
    if anterior2:
        a2, m2, filas2 = anterior2
        n2 = calendar.monthrange(a2, m2)[1]
        por_dni_p2 = {norm_dni(f[0]): f for f in filas2[1:] if f and str(f[0]).strip()}
    objetivo = _norm(area)
    salida = []
    for i, fila in enumerate(filas[1:], start=2):
        if not fila or len(fila) < 3 or not str(fila[2]).strip():
            continue
        if objetivo and _norm(fila[3] if len(fila) > 3 else "") != objetivo:
            continue
        dni = str(fila[0]).strip()
        actual = _codigos(fila, n)
        vacias = [d for d in range(1, n + 1) if not actual[d - 1]]
        base = {"dni": dni, "fila": i, "grado": str(fila[1]).strip() if len(fila) > 1 else "",
                "nombre": str(fila[2]).strip(), "vacias": len(vacias)}
        fp = por_dni_p.get(norm_dni(dni)) if dni else None
        if not fp or not vacias:
            salida.append({**base, "sugerencias": {}, "modelo": None, "confianza": None,
                           "nivel": "sin_historial" if not fp else "completo"})
            continue
        prev = _codigos(fp, n_p)
        prev2_info = None
        fp2 = por_dni_p2.get(norm_dni(dni))
        if fp2:
            prev2_info = (a2, m2, _codigos(fp2, n2))
        # Elegir modelo SIN mirar el mes destino: el que mejor predijo el anterior.
        modelo, confianza = "semanal", None
        if prev2_info:
            back = _predicciones(prev2_info[0], prev2_info[1], prev2_info[2], None, a_p, m_p, n_p)
            puntajes = {k: acierto(v, prev) for k, v in back.items()}
            puntajes = {k: (o / t if t else 0.0) for k, (o, t) in puntajes.items()}
            modelo = max(puntajes, key=puntajes.get)
            confianza = round(puntajes[modelo], 2)
        pred = _predicciones(a_p, m_p, prev, prev2_info, anio, mes, n)[modelo]
        sugerencias = {d: pred[d - 1] for d in vacias if pred[d - 1]}
        salida.append({**base, "sugerencias": sugerencias, "modelo": modelo,
                       "confianza": confianza, "nivel": nivel(confianza)})
    return salida
