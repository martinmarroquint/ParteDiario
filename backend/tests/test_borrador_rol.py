"""Borrador del rol por area (app/services/borrador_rol.py).

Uso (desde backend/):
    ./venv/Scripts/python.exe tests/test_borrador_rol.py
"""
import calendar
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.borrador_rol import generar_borrador  # noqa: E402

FALLAS = []
TOTAL = 0


def check(nombre, obtenido, esperado):
    global TOTAL
    TOTAL += 1
    ok = obtenido == esperado
    if not ok:
        FALLAS.append(nombre)
    print(f"[{'OK ' if ok else 'MAL'}] {nombre}: {obtenido!r}" + ("" if ok else f" (esperado {esperado!r})"))


ENC = ["DNI", "GRADO", "NOMBRE", "AREA", "CEL"] + [str(d) for d in range(1, 32)]
NOMBRE = {"M": "MAÑANA", "F": "FRANCO", "MT": "12 HRS M", "N": "12 HRS N", "V": "VACACIONES", "FE": "FERIADO"}


def fila(dni, nombre, area, codigos):
    return [dni, "S1 PNP", nombre, area, ""] + [NOMBRE.get(c, c) if c else "" for c in codigos] + [""] * (31 - len(codigos))


def semanal(anio, mes):
    """Lunes a viernes MAÑANA, fin de semana FRANCO."""
    n = calendar.monthrange(anio, mes)[1]
    return ["M" if date(anio, mes, d).weekday() < 5 else "F" for d in range(1, n + 1)]


CICLO = ["MT", "N", "F", "F"]


def ciclo(desde, n):
    return [CICLO[(desde + i) % 4] for i in range(n)]


# Oct (31), Nov (30) 2026 -> borrador de Dic 2026 (31)
octubre = [ENC, fila("1", "ADMIN UNO", "X", semanal(2026, 10)), fila("2", "TURNO DOS", "X", ciclo(0, 31)),
           fila("3", "OTRA AREA", "Y", semanal(2026, 10))]
noviembre = [ENC, fila("1", "ADMIN UNO", "X", semanal(2026, 11)), fila("2", "TURNO DOS", "X", ciclo(31, 30)),
             fila("3", "OTRA AREA", "Y", semanal(2026, 11))]
dic_dest = semanal(2026, 12)
dic_dest = [""] * 31
dic_dest_2 = [""] * 31
dic_dest_2[0:5] = ["V"] * 5           # vacaciones ya registradas
dic_dest_2[7] = "FE"                  # feriado ya puesto
diciembre = [ENC, fila("1", "ADMIN UNO", "x ", dic_dest), fila("2", "TURNO DOS", "X", dic_dest_2),
             fila("3", "OTRA AREA", "Y", [""] * 31), fila("9", "NUEVO", "X", [""] * 31)]

b = {p["dni"]: p for p in generar_borrador((2026, 12, diciembre), (2026, 11, noviembre), (2026, 10, octubre), "X")}

print("\n=== PATRONES ===")
uno = b["1"]
esperado = {d: c for d, c in enumerate(semanal(2026, 12), 1)}
check("semanal: continua L-V MAÑANA / fin de semana FRANCO", uno["sugerencias"], esperado)
check("confianza alta con patron regular", uno["nivel"], "alta")
dos = b["2"]
exp2 = {d: c for d, c in enumerate(ciclo(61, 31), 1) if d not in (1, 2, 3, 4, 5, 8)}
check("ciclo 12M-12N-F-F continua donde quedo noviembre", dos["sugerencias"], exp2)
check("modelo elegido: ciclo", dos["modelo"], "ciclo")

print("\n=== NO PISA NI INVENTA ===")
check("no pisa vacaciones ya registradas", any(d in dos["sugerencias"] for d in range(1, 6)), False)
check("no pisa el feriado ya puesto", 8 in dos["sugerencias"], False)
check("nunca sugiere ausencias ni feriados", {c for p in b.values() for c in p["sugerencias"].values()} <= {"M", "F", "MT", "N"}, True)
check("solo el area pedida (mayusculas/espacios iguales)", sorted(b), ["1", "2", "9"])
check("persona nueva sin historial", (b["9"]["nivel"], b["9"]["sugerencias"]), ("sin_historial", {}))
completo = generar_borrador((2026, 12, [ENC, fila("1", "ADMIN UNO", "X", semanal(2026, 12))]),
                            (2026, 11, noviembre), (2026, 10, octubre), "X")[0]
check("mes ya lleno: nada que sugerir", (completo["nivel"], completo["sugerencias"]), ("completo", {}))
sin2 = generar_borrador((2026, 12, diciembre), (2026, 11, noviembre), None, "X")
check("sin mes previo al anterior: confianza media por defecto", {p["dni"]: p["nivel"] for p in sin2 if p["sugerencias"]}, {"1": "media", "2": "media"})

print(f"\nRESULTADO: {TOTAL - len(FALLAS)}/{TOTAL} pruebas OK")
sys.exit(1 if FALLAS else 0)
