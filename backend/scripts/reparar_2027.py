"""Deja VACIAS las pestanas de 2027 que quedaron como copia de DICIEMBRE.

Que hace, para cada ENERO 2027 ... DICIEMBRE 2027:
  1. Seguridad: solo actua si los turnos (F:AJ) son IDENTICOS a DICIEMBRE,
     es decir, si nadie escribio nada todavia en esa pestana. Si alguien ya
     cargo turnos, la salta y lo informa. Las pestanas de 2026 NO se tocan.
  2. Vacia los turnos (F2:AJ...) conservando formato, colores y formulas.
  3. Pone en la fila 1 las fechas reales del mes (dias que no existen en
     blanco, p. ej. 29-31 de febrero).
  4. Verifica el resultado.

Uso (desde backend/):
    ./venv/Scripts/python.exe scripts/reparar_2027.py
"""
import asyncio
import calendar
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.sheets_service import GoogleSheetsService  # noqa: E402
from app.utils.hojas import nombre_hoja  # noqa: E402

ANIO = 2027
MODELO = "DICIEMBRE"
BASE_SERIE = date(1899, 12, 30)
ABREV = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]


def turnos(filas):
    return [[str(x).strip() for x in (r[5:36] + [""] * 31)[:31]] for r in filas]


def personas(datos):
    return [r for r in datos[1:] if len(r) > 2 and str(r[2]).strip()]


async def main() -> int:
    s = GoogleSheetsService()
    s.invalidate_all()
    modelo = personas(await s.get_range(MODELO, "A1:AJ400"))
    turnos_modelo = turnos(modelo)
    print(f"{MODELO}: {len(modelo)} personas (solo lectura, no se modifica)\n")

    saltadas = 0
    for mes in range(1, 13):
        hoja = nombre_hoja(mes, ANIO)
        datos = await s.get_range(hoja, "A1:AJ400")
        if not datos:
            print(f"  {hoja:<16} NO EXISTE (se omite)")
            saltadas += 1
            continue
        filas = personas(datos)
        n = len(filas)
        vacia = all(not any(t) for t in turnos(filas))
        copia_intacta = turnos(filas) == turnos_modelo
        if not (vacia or copia_intacta):
            print(f"  {hoja:<16} SALTADA: tiene turnos distintos a {MODELO} (alguien ya escribio)")
            saltadas += 1
            continue

        # 2. Vaciar turnos (n filas x 31 dias)
        if not vacia:
            await s._apps_script_action("updateRange", {
                "hoja": hoja, "rango": f"F2:AJ{n + 1}", "valores": [[""] * 31 for _ in range(n)],
            })
        # 3. Fechas reales del mes en la fila 1 (numero de serie de fecha)
        dias = calendar.monthrange(ANIO, mes)[1]
        encabezado = [(date(ANIO, mes, d) - BASE_SERIE).days if d <= dias else "" for d in range(1, 32)]
        await s._apps_script_action("updateRange", {
            "hoja": hoja, "rango": "F1:AJ1", "valores": [encabezado],
        })
        print(f"  {hoja:<16} limpiada ({n} personas, {dias} dias)")

    # 4. Verificacion
    print("\nVerificacion:")
    s.invalidate_all()
    errores = 0
    for mes in range(1, 13):
        hoja = nombre_hoja(mes, ANIO)
        datos = await s.get_range(hoja, "A1:AJ400")
        filas = personas(datos)
        cab = datos[0] if datos else []
        dias = calendar.monthrange(ANIO, mes)[1]
        dia1 = str(cab[5]) if len(cab) > 5 else ""
        celdas = sum(1 for t in turnos(filas) for x in t if x)
        ok = celdas == 0 and dia1.endswith(f"1{ABREV[mes - 1]}") and sum(1 for c in cab[5:36] if str(c).strip()) == dias
        errores += not ok
        print(f"  {'OK ' if ok else 'REVISAR'} {hoja:<16} personas={len(filas)} dia1='{dia1}' dias={dias} celdas_con_turno={celdas}")

    s.invalidate_all()
    print(f"\n{MODELO} despues: {len(personas(await s.get_range(MODELO, 'A1:AJ400')))} personas, "
          f"{sum(1 for t in turnos(personas(await s.get_range(MODELO, 'A1:AJ400'))) for x in t if x)} celdas con turno (sin cambios)")
    print("\nListo: 2027 vacio y listo para usar." if not errores and not saltadas else f"\nRevisar: {errores} con error, {saltadas} saltadas.")
    return 1 if errores else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
