"""Reporte anual de descansos medicos (app/services/reporte_descansos.py).

Uso (desde backend/):
    ./venv/Scripts/python.exe tests/test_reporte_descansos.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.reporte_descansos import calcular_descansos  # noqa: E402
from app.services.saldo_vacaciones import filtrar_por_permiso  # noqa: E402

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
DM, F = "DESCANSO MEDICO", "FRANCO"


def fila(dni, nombre, area, dias):
    return [dni, "S1 PNP", nombre, area, ""] + [dias.get(d, "MAÑANA") for d in range(1, 32)]


# 2027: ene 1 viernes. A: tres episodios cortos pegados al franco -> revisar
enero = [ENC,
         fila("1", "A", "X", {4: F, 5: DM, 11: DM, 12: F, 19: DM, 20: DM, 21: F, 31: DM}),  # 31 continua en feb
         fila("2", "B", "X", {d: DM for d in range(10, 25)}),                              # 1 episodio largo
         fila("3", "C", "Y", {}),                                                          # sin DM
         fila("4", "D", "Y", {2: DM, 9: DM, 16: DM})]                                      # cortos, no pegados
febrero = [ENC,
           fila("1", "A", "X", {1: DM, 2: DM}),
           fila("2", "B", "X", {}),
           fila("4", "D", "Y", {})]

r = {p["dni"]: p for p in calcular_descansos({1: enero, 2: febrero}, 2027)}

print("\n=== CONTEO ===")
a = r["1"]
check("dias totales", a["dias"], 7)
check("episodio que cruza de mes se une (31 ene - 2 feb)", a["episodios"], 4)
check("ultimo episodio", (a["detalle"][-1]["inicio"], a["detalle"][-1]["fin"], a["detalle"][-1]["dias"]),
      ("2027-01-31", "2027-02-02", 3))
check("episodios cortos (1-2 dias)", a["cortos"], 3)
check("pegados a franco", a["junto_a_descanso"], 3)
check("por mes", a["por_mes"], {1: 5, 2: 2})
check("se marca para revisar", a["revisar"], True)
check("motivos: recurrente + cortos", a["motivos"][:2], ["4 episodios en el año (recurrente)", "3 de 4 son de 1-2 días"])
check("esperado por azar calculado", 0 < a["junto_esperado"] < 1, True)
b = r["2"]
check("episodio largo: 1 episodio de 15 dias", (b["episodios"], b["dias"], b["promedio"]), (1, 15, 15.0))
check("largo no se marca", b["revisar"], False)
check("sin descansos no aparece", "3" in r, False)
d = r["4"]
check("3 episodios: recurrente", (d["revisar"], d["junto_a_descanso"]), (True, 0))
dos = calcular_descansos({1: [ENC, fila("5", "E", "X", {3: DM, 20: DM})]}, 2027)[0]
check("2 episodios: no se marca", dos["revisar"], False)
check("orden: mas dias primero", [p["dni"] for p in calcular_descansos({1: enero, 2: febrero}, 2027)], ["2", "1", "4"])

print("\n=== PERMISOS (dato de salud) ===")
todos = calcular_descansos({1: enero, 2: febrero}, 2027)
check("admin ve todo", len(filtrar_por_permiso(todos, [4], [], "", "")), 3)
check("jefe solo su area", sorted(p["dni"] for p in filtrar_por_permiso(todos, [1], ["Y"], "9", "Z")), ["4"])
areas_todas = sorted({p["area"] for p in todos})
otra = next(a for a in areas_todas if a != "Y")
check("jefe + area de consulta: ve ambas",
      sorted({p["area"] for p in filtrar_por_permiso(todos, [1], ["Y"], "9", "Z", [otra])}), sorted({"Y", otra}))
check("usuario con area de consulta: la ve",
      {p["area"] for p in filtrar_por_permiso(todos, [0], [], "9", "Z", [otra])}, {otra})

print(f"\nRESULTADO: {TOTAL - len(FALLAS)}/{TOTAL} pruebas OK")
sys.exit(1 if FALLAS else 0)
