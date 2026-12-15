"""Auditoria de cuentas y roles (solo lectura; no modifica nada).

Revisa contra el rol del mes indicado (por defecto el mes en curso):
1. Cuentas sin rol, o con una combinacion donde el rol principal tapa al de
   jefe (p. ej. jefe de area + tramite: se le trataria solo como tramite).
2. Jefes sin areas, o con un area que NO existe en el rol (una letra
   distinta basta para que el conducto regular no los encuentre).
3. Cuentas duplicadas (mismo DNI, ignorando ceros a la izquierda).
4. Cuentas que no encuentran su fila en el rol ("Mi rol" vacio) o que
   encuentran mas de una.
5. Areas cuyo conducto regular solo llega al administrador.

Uso (desde backend/):
    ./venv/Scripts/python.exe scripts/auditar_roles.py
    ./venv/Scripts/python.exe scripts/auditar_roles.py "ENERO 2027"
"""
import asyncio
import collections
import difflib
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.saldo_vacaciones import dni_de_usuario  # noqa: E402
from app.services.sheets_service import GoogleSheetsService  # noqa: E402
from app.services.solicitud_service import SolicitudService  # noqa: E402
from app.services.user_service import UserService  # noqa: E402
from app.utils.dni import mismo_dni, norm_dni  # noqa: E402
from app.utils.hojas import hoja_actual  # noqa: E402

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

NOMBRE_ROL = {0: "efectivo", 1: "jefe de area", 2: "jefe de departamento", 3: "jefe de division",
              4: "administrador", 5: "tramite", 6: "visualizador"}


def norm(texto) -> str:
    s = unicodedata.normalize("NFKD", str(texto or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.upper().split())


def es_fila_propia(fila, u) -> bool:
    """Misma regla que el front (rolMes.esFilaPropia)."""
    du, df = dni_de_usuario(u), str(fila[0]).strip()
    if du and df:
        return mismo_dni(du, df)
    return bool(norm(u.nombre)) and norm(fila[2]) == norm(u.nombre)


async def main(hoja: str) -> int:
    s = GoogleSheetsService()
    cuentas = [u for u in await UserService(s).get_all_users() if u.activo]
    filas = [f for f in (await s.get_range(hoja, "A:AJ"))[1:] if len(f) > 3 and str(f[2]).strip()]
    areas_rol = collections.Counter(norm(f[3]) for f in filas)
    problemas = 0

    print(f"=== {len(cuentas)} cuentas activas · rol de {hoja}: {len(filas)} personas, {len(areas_rol)} areas ===")
    combos = collections.Counter(tuple(sorted(u.roles or [])) for u in cuentas)
    for k, n in combos.most_common():
        print(f"  {n:>3}  {' + '.join(NOMBRE_ROL.get(r, str(r)) for r in k) or 'SIN ROL'}")

    print("\n--- 1. Roles ---")
    for u in cuentas:
        if not u.roles:
            problemas += 1
            print(f"  ! {u.usuario}: sin rol")
            continue
        efectivos = [r for r in u.roles if r != 6] or list(u.roles)
        principal = max(efectivos)
        if any(r in (1, 2, 3) for r in u.roles) and principal not in (1, 2, 3, 4):
            problemas += 1
            print(f"  ! {u.nombre}: roles {u.roles} -> se le trata como {NOMBRE_ROL.get(principal)} y pierde 'jefe'")

    print("\n--- 2. Areas de los jefes ---")
    for u in cuentas:
        if not any(r in (1, 2, 3) for r in u.roles or []):
            continue
        if not u.areas:
            problemas += 1
            print(f"  ! {u.nombre}: es jefe y no tiene areas")
        for a in u.areas:
            if norm(a) not in areas_rol and norm(a) != "TODAS":
                problemas += 1
                parecidas = difflib.get_close_matches(norm(a), list(areas_rol), n=1, cutoff=0.85)
                print(f"  ! {u.nombre}: area '{a}' no existe en el rol" + (f" (¿quiso decir '{parecidas[0]}'?)" if parecidas else ""))

    print("\n--- 3. Cuentas duplicadas ---")
    por_dni = collections.defaultdict(list)
    for u in cuentas:
        d = dni_de_usuario(u)
        if d:
            por_dni[norm_dni(d)].append(u.usuario)
    for d, v in por_dni.items():
        if len(v) > 1:
            problemas += 1
            print(f"  ! DNI {d}: {v}")

    print("\n--- 4. Mi rol (fila de cada cuenta) ---")
    for u in cuentas:
        if 4 in (u.roles or []):
            continue
        n = sum(es_fila_propia(f, u) for f in filas)
        if n > 1:
            problemas += 1
            print(f"  ! {u.nombre}: encuentra {n} filas (homonimos)")
        elif n == 0 and 0 in (u.roles or []):
            problemas += 1
            print(f"  ! {u.nombre} ({u.usuario}): no encuentra su fila en {hoja}")

    print("\n--- 5. Conducto regular por area ---")
    svc = SolicitudService(s)
    for a in sorted(areas_rol):
        if a == "SIN_SERVICIO":
            continue
        cadena = await svc._build_cadena_aprobacion(a, incluir_admin=True)
        if not [c for c in cadena if c.get("nivel") != 4]:
            problemas += 1
            print(f"  ! {a} ({areas_rol[a]} personas): sus solicitudes van directo al administrador")

    print(f"\nRESULTADO: {'sin problemas' if not problemas else f'{problemas} problema(s) para revisar'}")
    return 0 if not problemas else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else hoja_actual())))
