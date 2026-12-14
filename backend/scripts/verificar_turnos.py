"""Verifica los turnos contra la hoja BD (la fuente de verdad).

1. Lista los turnos de BD (columna A = texto, B = horas) y como los entrega
   la API (/roles/turnos): codigo y color de cada uno.
2. Avisa si el respaldo del codigo (app/utils/turnos.py) tiene otro texto u
   otras horas que BD, o si BD tiene un turno sin codigo/color asignado.
3. Revisa las pestanas de los meses: toda celda con turno debe usar un texto
   EXACTO de BD.

Solo lee; no modifica nada.

Uso (desde backend/):
    ./venv/Scripts/python.exe scripts/verificar_turnos.py
    ./venv/Scripts/python.exe scripts/verificar_turnos.py "DICIEMBRE" "ENERO 2027"
"""
import asyncio
import collections
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.sheets_service import GoogleSheetsService  # noqa: E402
from app.utils import turnos as T  # noqa: E402
from app.utils.hojas import hoy_lima, nombre_hoja  # noqa: E402

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def meses_por_defecto() -> list[str]:
    hoy = hoy_lima()
    m, a = hoy.month, hoy.year
    previo = (m - 2) % 12 + 1, a if m > 1 else a - 1
    sig = m % 12 + 1, a if m < 12 else a + 1
    return [nombre_hoja(*previo), nombre_hoja(m, a), nombre_hoja(*sig)]


async def main(pestanas: list[str]) -> int:
    s = GoogleSheetsService()
    bd = await s.get_range("BD", "A:B")
    filas = [r for r in (bd or [])[1:] if r and str(r[0]).strip()]
    if not filas:
        print("ERROR: la pestana BD no tiene turnos en la columna A.")
        return 1
    problemas = 0

    print(f"=== HOJA BD: {len(filas)} turnos ===")
    for t in T.turnos_desde_bd(filas):
        print(f"  {t['codigo']:>5}  {t['horas']:>3} h  {t['color']}  {t['nombre']}")

    print("\n=== RESPALDO DEL CODIGO vs BD ===")
    del_codigo = {t["codigo"]: t for t in T.catalogo()}
    codigos_bd = set()
    for r in filas:
        nombre = str(r[0]).strip()
        horas = str(r[1]).strip() if len(r) > 1 else ""
        c = T.codigo_de_nombre(nombre)
        if not c:
            problemas += 1
            print(f"  NUEVO EN BD sin abreviatura ni color: {nombre!r} -> agregarlo en app/utils/turnos.py")
            continue
        codigos_bd.add(c)
        t = del_codigo[c]
        if t["nombre"] != nombre:
            problemas += 1
            print(f"  {c}: texto distinto. BD={nombre!r}  codigo={t['nombre']!r}")
        if str(t["horas"]) != horas:
            problemas += 1
            print(f"  {c}: horas distintas. BD={horas!r}  codigo={t['horas']}")
    for c, t in del_codigo.items():
        if c not in codigos_bd:
            print(f"  (aviso) {c} {t['nombre']!r} esta en el codigo pero ya no en BD: no se ofrecera.")
    if not problemas:
        print("  OK: el respaldo coincide con BD.")

    validos = {str(r[0]).strip() for r in filas}
    for pest in pestanas:
        try:
            rows = await s.get_range(pest, "A:AJ")
        except Exception as e:
            print(f"\n=== {pest}: no se pudo leer ({e}) ===")
            continue
        cnt = collections.Counter()
        donde = collections.defaultdict(list)
        for i, r in enumerate(rows[1:], start=2):
            for d, v in enumerate(r[5:36] if len(r) > 5 else [], start=1):
                v = str(v).strip()
                if v:
                    cnt[v] += 1
                    if v not in validos and len(donde[v]) < 3:
                        donde[v].append(f"fila {i} dia {d}")
        raros = {v: n for v, n in cnt.items() if v not in validos}
        print(f"\n=== {pest}: {sum(cnt.values())} celdas con turno, {len(cnt)} textos distintos ===")
        if raros:
            problemas += len(raros)
            for v, n in sorted(raros.items(), key=lambda x: -x[1]):
                print(f"  NO ESTA EN BD: {v!r} ({n} celdas, p. ej. {', '.join(donde[v])})")
        else:
            print("  OK: todas las celdas usan un texto de BD.")

    print(f"\nRESULTADO: {'sin problemas' if not problemas else f'{problemas} problema(s)'}")
    return 0 if not problemas else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1:] or meses_por_defecto())))
