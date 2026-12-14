"""Deja listo el anio 2027 en un solo paso.

1. Recrea el padron PERSONAL desde la pestana DICIEMBRE (solo si el padron
   actual no tiene ediciones manuales: si las tiene, se detiene).
2. Genera ENERO 2027 ... DICIEMBRE 2027 copiando el formato de DICIEMBRE
   y cargando el personal ACTIVO del padron. Los meses que ya existen no
   se tocan, asi que se puede volver a ejecutar sin duplicar nada.
3. Verifica cada pestana creada (fechas, cantidad de personal, turnos vacios).

Uso (desde backend/):
    ./venv/Scripts/python.exe scripts/preparar_2027.py
"""
import asyncio
import collections
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.sheets_service import GoogleSheetsService  # noqa: E402
from app.utils.hojas import nombre_hoja  # noqa: E402

ANIO = 2027
MODELO = "DICIEMBRE"
RESPONSABLE = "ADMINISTRADOR"


async def main() -> int:
    s = GoogleSheetsService()
    ping = await s._apps_script_action("ping", {})
    print(f"Apps Script version {ping.get('version')}")
    if str(ping.get("version", "")) < "14":
        print("ERROR: se necesita el Apps Script 14.x publicado.")
        return 1

    # ---- 1. Padron desde DICIEMBRE --------------------------------------
    s.invalidate_all()
    padron = await s.get_range("PERSONAL", "A:J")
    filas = padron[1:] if padron else []
    marcas = collections.Counter(r[9] if len(r) > 9 else "" for r in filas)
    if len(marcas) > 1:
        print("El padron ya tiene ediciones manuales: NO se recrea (se usa tal cual).")
    else:
        r = await s._apps_script_action("padronInicializar", {
            "hojaOrigen": MODELO, "responsable": RESPONSABLE, "forzar": True,
        })
        print(f"Padron recreado desde {MODELO}: {r.get('total')} personas")
        if r.get("sinDni"):
            print("  Sin DNI:", ", ".join(r["sinDni"]))
        for d in r.get("dniDuplicados") or []:
            print(f"  DNI {d['dni']} repetido: {' / '.join(d['nombres'])}")

    s.invalidate_all()
    activos = [r for r in (await s.get_range("PERSONAL", "A:J"))[1:]
               if len(r) > 2 and r[2].strip() and (r[5] if len(r) > 5 else "").upper() != "BAJA"]
    print(f"Personal activo en el padron: {len(activos)}\n")

    # ---- 2. Generar los 12 meses ----------------------------------------
    for mes in range(1, 13):
        hoja = nombre_hoja(mes, ANIO)
        r = await s._apps_script_action("generarMes", {
            "mes": mes, "anio": ANIO, "plantilla": MODELO, "responsable": RESPONSABLE,
        })
        estado = "creada" if r.get("creada") else "ya existia"
        print(f"  {hoja:<16} {estado}")

    # ---- 3. Verificar ----------------------------------------------------
    print("\nVerificacion:")
    s.invalidate_all()
    errores = 0
    for mes in range(1, 13):
        hoja = nombre_hoja(mes, ANIO)
        datos = await s.get_range(hoja, "A1:AJ400")
        personas = [r for r in datos[1:] if len(r) > 2 and r[2].strip()]
        cabecera = datos[0] if datos else []
        dias = sum(1 for c in cabecera[5:36] if str(c).strip())
        con_turnos = sum(1 for r in personas if any(str(x).strip() for x in r[5:36]))
        ok = len(personas) == len(activos) and dias > 0 and con_turnos == 0
        errores += not ok
        print(f"  {'OK ' if ok else 'REVISAR'} {hoja:<16} personal={len(personas)} dias={dias} "
              f"primer_dia='{cabecera[5] if len(cabecera) > 5 else ''}' filas_con_turnos={con_turnos}")
    print("\nListo: 2027 preparado." if not errores else f"\n{errores} pestana(s) para revisar.")
    return 1 if errores else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
