"""Saldo anual de vacaciones (app/services/saldo_vacaciones.py).

Uso (desde backend/):
    ./venv/Scripts/python.exe tests/test_saldo_vacaciones.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.saldo_vacaciones import calcular_saldos, filtrar_por_permiso  # noqa: E402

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


def fila(dni, nombre, area, dias):
    """dias: {dia: texto de la celda}"""
    celdas = [dias.get(d, "MAÑANA") for d in range(1, 32)]
    return [dni, "S1 PNP", nombre, area, ""] + celdas


VAC = "VACACIONES"
PCV = "PERMISO A CUENTA DE VACACIONES"

enero = [ENC,
         fila("11111111", "PEREZ ANA", "AREA X", {d: VAC for d in range(1, 11)}),          # 10
         fila("22222222", "ROJAS LUIS", "AREA Y", {1: PCV, 2: PCV}),                       # 2 (PCV)
         fila("33333333", "PEREZ ANA", "AREA Y", {}),                                      # homonimo
         fila("", "SIN DNI JUAN", "AREA X", {5: VAC})]
febrero = [ENC,
           fila("11111111", "PEREZ ANA", "AREA Z", {d: VAC for d in range(1, 16)}),        # 15
           fila("22222222", "ROJAS LUIS", "AREA Y", {d: "vacaciones" for d in range(3, 8)}),  # 5 (minusc.)
           fila("", "Sin Dni  Juan", "AREA X", {6: VAC})]
marzo = [ENC,
         fila("11111111", "PEREZ ANA", "AREA Z", {d: VAC for d in range(1, 11)}),          # 10 -> 35
         fila("44444444", "", "AREA X", {1: VAC})]                                        # sin nombre: se ignora

r = {p["dni"] or p["nombre"]: p for p in calcular_saldos({1: enero, 2: febrero, 3: marzo})}

print("\n=== CONTEO ===")
ana = r["11111111"]
check("usados en el anio", ana["usados"], 35)
check("restantes (puede ser negativo)", ana["restantes"], -5)
check("excedido", ana["excedido"], True)
check("detalle por mes", ana["por_mes"], {1: 10, 2: 15, 3: 10})
check("area del mes mas reciente", ana["area"], "AREA Z")
luis = r["22222222"]
check("PCV descuenta", (luis["pcv"], luis["vacaciones"], luis["usados"]), (2, 5, 7))
check("restantes", luis["restantes"], 23)
check("homonimo con otro DNI es otra persona", r["33333333"]["usados"], 0)
sin = r["Sin Dni  Juan"]
check("sin DNI: se une por nombre normalizado", sin["usados"], 2)
check("fila sin nombre se ignora", "44444444" in r, False)
check("cupo", ana["cupo"], 30)
check("mes sin hoja no rompe", calcular_saldos({1: enero, 2: None})[0]["cupo"], 30)

print("\n=== PERMISOS ===")
todos = calcular_saldos({1: enero, 2: febrero})
ver = lambda roles, areas, dni, nombre: sorted(p["dni"] or p["nombre"] for p in filtrar_por_permiso(todos, roles, areas, dni, nombre))  # noqa: E731
check("administrador ve a todos", len(ver([4], [], "", "")), 4)
check("visualizador ve a todos", len(ver([6], [], "", "")), 4)
check("jefe ve su area y la propia", ver([1], ["area y"], "11111111", "PEREZ ANA"), ["11111111", "22222222", "33333333"])
check("efectivo solo la suya", ver([0], [], "22222222", "ROJAS LUIS"), ["22222222"])
check("efectivo no ve al homonimo", ver([0], [], "33333333", "PEREZ ANA"), ["33333333"])
check("efectivo sin DNI: por nombre", ver([0], [], "", "SIN DNI JUAN"), ["Sin Dni  Juan"])

print(f"\nRESULTADO: {TOTAL - len(FALLAS)}/{TOTAL} pruebas OK")
sys.exit(1 if FALLAS else 0)
