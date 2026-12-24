"""Exoneracion de esfuerzo fisico: diagnostico CIE-10 obligatorio.

Como correrlo:
    cd backend
    .\\venv\\Scripts\\python.exe tests\\test_exoneracion_cie10.py
"""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.exoneracion_service import ExoneracionService, _cie10, _a_dict, EXONERACIONES_HEADER  # noqa: E402

RESULTADOS = []


def check(nombre, obtenido, esperado):
    ok = obtenido == esperado
    print(f"[{'OK ' if ok else 'MAL'}] {nombre}" + ("" if ok else f"\n      obtenido: {obtenido!r}\n      esperado: {esperado!r}"))
    RESULTADOS.append(ok)


class Admin:
    id, nombre, roles, areas = 1, "ADMIN", [4], []


class FakeSheets:
    def __init__(self):
        self.filas = [EXONERACIONES_HEADER[:-1]]  # hoja antigua, sin la columna cie10
        self.celdas = {}

    async def asegurar_hoja(self, *a, **k):
        return True

    async def get_range(self, hoja, *a, **k):
        return self.filas

    async def update_cell(self, hoja, celda, valor):
        self.celdas[celda] = valor

    async def append_row(self, hoja, valores):
        self.filas.append(valores)


async def main():
    check("limpia espacios y repetidos",
          _cie10("  J45.9 -  Asma | j45.9 - Asma | | M54.5 - Lumbago "), "J45.9 - Asma | M54.5 - Lumbago")
    check("vacio", _cie10(""), "")
    check("maximo 10", len(_cie10(" | ".join(f"A{i:02d} - x" for i in range(15))).split(" | ")), 10)

    sh = FakeSheets()
    svc = ExoneracionService(sh)
    base = {"nombre": "PEREZ", "area": "A", "desde": "2027-01-05", "hasta": "2027-01-19", "medico": "DR X"}
    try:
        await svc.crear(Admin(), base)
        check("sin CIE-10: se rechaza", "guardo", "error")
    except ValueError as e:
        check("sin CIE-10: se rechaza", "CIE-10" in str(e), True)

    e = await svc.crear(Admin(), {**base, "cie10": "S83.5 - Esguince de rodilla"})
    check("se guarda en la columna R", sh.filas[-1][17], "S83.5 - Esguince de rodilla")
    check("hoja antigua: se agrega la cabecera", sh.celdas.get("R1"), "cie10")
    check("se lee de vuelta", _a_dict(sh.filas[-1])["cie10"], "S83.5 - Esguince de rodilla")
    check("filas antiguas sin cie10 no fallan", _a_dict(["x"] * 17)["cie10"], "")
    check("respuesta incluye el CIE-10", e["cie10"], "S83.5 - Esguince de rodilla")

    fallos = RESULTADOS.count(False)
    print(f"\nRESULTADO: {len(RESULTADOS) - fallos}/{len(RESULTADOS)} pruebas OK")
    return 0 if fallos == 0 else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
