"""Editar un usuario escribe TODOS sus campos en UNA sola llamada a Apps Script
(antes eran hasta 7 llamadas en serie, ~2 s cada una).

Como correrlo:
    cd backend
    .\\venv\\Scripts\\python.exe tests\\test_usuario_lote.py
"""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.models.user import UserUpdate  # noqa: E402
from app.services.user_service import UserService, HOJA_USUARIOS  # noqa: E402

RESULTADOS = []


def check(nombre, obtenido, esperado):
    ok = obtenido == esperado
    print(f"[{'OK ' if ok else 'MAL'}] {nombre}" + ("" if ok else f"\n      obtenido: {obtenido!r}\n      esperado: {esperado!r}"))
    RESULTADOS.append(ok)


class FakeSheets:
    def __init__(self, respuesta=None):
        self.llamadas = []
        self.respuesta = respuesta or {"success": True}

    async def find_row_index(self, hoja, col, valor):
        return 7

    async def _apps_script_action(self, accion, data):
        self.llamadas.append((accion, data))
        return self.respuesta

    async def update_cell(self, *a):
        self.llamadas.append(("updateCell", a))


class Servicio(UserService):
    async def get_user_by_id(self, user_id):
        return object()


async def main():
    sh = FakeSheets()
    await Servicio(sh).update_user(5, UserUpdate(nombre="PEREZ, ANA", correo="", roles=[1, 2],
                                                 areas=["UCI"], areas_consulta=[], activo=False))
    check("una sola llamada", len(sh.llamadas), 1)
    accion, data = sh.llamadas[0]
    check("accion por lote", (accion, data["hoja"]), ("guardarLoteCeldas", HOJA_USUARIOS))
    check("celdas en su fila y columna", {(c["fila"], c["columna"]): c["valor"] for c in data["celdas"]}, {
        (7, "B"): "PEREZ, ANA", (7, "C"): "", (7, "G"): "1,2", (7, "H"): '["UCI"]',
        (7, "M"): "FALSE", (7, "O"): "[]",
    })

    sh = FakeSheets()
    await Servicio(sh).update_user(5, UserUpdate())
    check("sin campos: no llama a Apps Script", sh.llamadas, [])

    sh = FakeSheets({"success": False, "error": "Hoja no encontrada"})
    try:
        await Servicio(sh).update_user(5, UserUpdate(nombre="PEREZ, ANA"))
        check("si Apps Script falla, se informa", "sin error", "RuntimeError")
    except RuntimeError as e:
        check("si Apps Script falla, se informa", str(e), "Hoja no encontrada")

    fallos = RESULTADOS.count(False)
    print(f"\nRESULTADO: {len(RESULTADOS) - fallos}/{len(RESULTADOS)} pruebas OK")
    return 0 if fallos == 0 else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
