"""Identificacion de personas (DNI) - casos reales que rompieron "Mi rol".

1. 13 cuentas guardan el usuario de ingreso en el campo dni
   ('vizcarrazorrilla'): no es un DNI y no debe compararse como tal.
2. DNIs que perdieron el 0 inicial: '02429638' en el rol y '2429638' en la
   cuenta (o en otra pestana) son la MISMA persona.

Uso (desde backend/):
    ./venv/Scripts/python.exe tests/test_identidad.py
"""
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.saldo_vacaciones import (  # noqa: E402
    calcular_saldos, clave_persona, dni_de_usuario, es_propia, filtrar_por_permiso, parece_dni,
)
from app.utils.dni import mismo_dni, norm_dni  # noqa: E402

FALLAS = []
TOTAL = 0


def check(nombre, obtenido, esperado):
    global TOTAL
    TOTAL += 1
    ok = obtenido == esperado
    if not ok:
        FALLAS.append(nombre)
    print(f"[{'OK ' if ok else 'MAL'}] {nombre}: {obtenido!r}" + ("" if ok else f" (esperado {esperado!r})"))


print("\n=== QUE ES UN DNI ===")
check("8 digitos", parece_dni("02429638"), True)
check("7 digitos (perdio el 0)", parece_dni("2429638"), True)
check("carnet de extranjeria", parece_dni("CE123456"), True)
check("usuario de ingreso NO es DNI", parece_dni("vizcarrazorrilla"), False)
check("vacio", parece_dni(""), False)

print("\n=== DNI DE LA CUENTA ===")
u = lambda dni, usuario: SimpleNamespace(dni=dni, usuario=usuario)  # noqa: E731
check("campo dni con el usuario -> sin DNI", dni_de_usuario(u("vizcarrazorrilla", "vizcarrazorrilla")), "")
check("usuario de ingreso = DNI", dni_de_usuario(u("", "40203696")), "40203696")
check("campo dni valido", dni_de_usuario(u("02429638", "barreto")), "02429638")

print("\n=== CEROS A LA IZQUIERDA ===")
check("normaliza", norm_dni("02429638"), "2429638")
check("mismo DNI con y sin 0", mismo_dni("02429638", "2429638"), True)
check("distintos", mismo_dni("02429638", "2429639"), False)
check("vacios no son iguales", mismo_dni("", ""), False)
check("carnet: mayusculas", mismo_dni("ce123", "CE123"), True)
check("misma clave en todos los meses", clave_persona(["02429638", "", "X"]) == clave_persona(["2429638", "", "X"]), True)

print("\n=== MI SALDO / MI FILA ===")
persona = {"dni": "02429638", "nombre": "BARRETO MAMANI, MARIA YSABEL"}
check("cuenta sin el 0 encuentra su fila", es_propia(persona, "2429638", "OTRO"), True)
check("cuenta con usuario en el dni: por nombre", es_propia(persona, dni_de_usuario(u("barretomamani", "barretomamani")), "Barreto Mamani,  Maria Ysabel"), True)
check("homonimo con otro DNI no es propia", es_propia(persona, "99999999", "BARRETO MAMANI, MARIA YSABEL"), False)
ENC = ["DNI", "G", "NOMBRE", "AREA", "C"] + [""] * 31
mes1 = [ENC, ["02429638", "S1", "BARRETO MAMANI, MARIA YSABEL", "X", ""] + ["VACACIONES"] * 5]
mes2 = [ENC, ["2429638", "S1", "BARRETO MAMANI, MARIA YSABEL", "X", ""] + ["VACACIONES"] * 3]
saldos = calcular_saldos({1: mes1, 2: mes2})
check("misma persona aunque cambie el 0 entre meses (no se parte en dos)", (len(saldos), saldos[0]["usados"]), (1, 8))
check("el efectivo ve su saldo con su cuenta sin 0",
      len(filtrar_por_permiso(saldos, [0], [], "2429638", "X")), 1)

print(f"\nRESULTADO: {TOTAL - len(FALLAS)}/{TOTAL} pruebas OK")
sys.exit(1 if FALLAS else 0)
