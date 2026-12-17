"""La sesion NO se cierra por un fallo temporal de Google Sheets.

Antes, si la lectura de USUARIOS fallaba (cuota, lentitud, red), el backend
respondia 401 y el navegador cerraba la sesion del usuario.

Uso (desde backend/):
    ./venv/Scripts/python.exe tests/test_sesion.py
"""
import asyncio
import os
import sys
from pathlib import Path

os.environ.setdefault("JWT_SECRET", "solo-para-pruebas-" + "x" * 32)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException  # noqa: E402
from fastapi.security import HTTPAuthorizationCredentials  # noqa: E402

from app.middleware import auth  # noqa: E402
from app.models.user import User  # noqa: E402
from app.utils.security import create_access_token  # noqa: E402

FALLAS = []
TOTAL = 0


def check(nombre, obtenido, esperado):
    global TOTAL
    TOTAL += 1
    ok = obtenido == esperado
    if not ok:
        FALLAS.append(nombre)
    print(f"[{'OK ' if ok else 'MAL'}] {nombre}: {obtenido!r}" + ("" if ok else f" (esperado {esperado!r})"))


# UserService lee la hoja con get_range. Si Google falla sin copia previa,
# get_range devuelve [] (la hoja real nunca esta vacia: tiene cabecera).
class SheetsFallando:
    async def get_range(self, *a, **k):
        return []


class SheetsSinUsuario:
    # Hoja leida bien (cabecera + otro usuario), pero sin el id buscado.
    async def get_range(self, *a, **k):
        return [["ID", "NOMBRE", "USUARIO"], ["1", "OTRA PERSONA", "87654321"]]


def credencial(user_id):
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=create_access_token({"sub": str(user_id)}))


async def codigo(cred):
    try:
        await auth.get_current_user(cred)
        return 200
    except HTTPException as e:
        return e.status_code


async def main():
    svc = auth._user_service
    original = svc.sheets
    try:
        print("\n=== SESION ANTE FALLOS DE GOOGLE SHEETS ===")
        svc._cache.clear()
        svc.sheets = SheetsFallando()
        check("Sheets falla y no hay dato previo: 503 (no 401)", await codigo(credencial(7)), 503)

        u = User(id=7, nombre="PRUEBA", usuario="12345678", roles=[0], areas=[], activo=True)
        svc._cache_set(7, u)
        svc._cache[7] = (svc._cache[7][0] - 600, u)  # TTL vencido hace rato
        r = await auth.get_current_user(credencial(7))
        check("Sheets falla con dato previo: la sesion sigue", r.nombre, "PRUEBA")

        svc._cache[7] = (svc._cache[7][0] - 9 * 3600, u)  # mas viejo que una sesion
        check("dato previo de mas de 8 h no se usa", await codigo(credencial(7)), 503)

        print("\n=== CASOS QUE SI CIERRAN LA SESION ===")
        svc._cache.clear()
        svc.sheets = SheetsSinUsuario()
        check("usuario que ya no existe: 401", await codigo(credencial(99)), 401)
        bad = HTTPAuthorizationCredentials(scheme="Bearer", credentials="no.es.un.token")
        check("token invalido: 401", await codigo(bad), 401)
    finally:
        svc.sheets = original
        svc._cache.clear()

    print(f"\nRESULTADO: {TOTAL - len(FALLAS)}/{TOTAL} pruebas OK")
    return 1 if FALLAS else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
