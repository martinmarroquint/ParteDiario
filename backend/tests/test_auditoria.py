"""Verificacion de la auditoria del sistema (hoja AUDITORIA).

Cubre, sin tocar la red: texto seguro para la hoja (sin formulas), diferencias
legibles antes -> despues, nombres de roles, desglose de las escrituras del rol
por persona y dia, y la cola de escritura (en orden, con reintento).

Como correrlo:
    cd backend
    .\\venv\\Scripts\\python.exe tests\\test_auditoria.py
"""
import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("JWT_SECRET", "solo-para-pruebas-" + "x" * 32)

from app.services import auditoria  # noqa: E402
from app.routers import sheets_proxy  # noqa: E402

RESULTADOS = []


def check(nombre, obtenido, esperado):
    ok = obtenido == esperado
    print(f"[{'OK ' if ok else 'MAL'}] {nombre}" + ("" if ok else f"\n      obtenido: {obtenido!r}\n      esperado: {esperado!r}"))
    RESULTADOS.append(ok)


class U:
    id, usuario, nombre, roles = 9, "40000000", "ADMIN PRUEBA", [4]


class FakeSheets:
    def __init__(self, fallos=0):
        self.filas, self.fallos = [], fallos

    async def asegurar_hoja(self, *a, **k):
        return True

    async def append_row(self, hoja, valores):
        if self.fallos:
            self.fallos -= 1
            raise RuntimeError("Google no responde")
        self.filas.append(valores)
        return {"success": True}

    async def get_range(self, hoja, rango="", ttl=None):
        return [["DNI", "GRADO", "NOMBRE"], ["111", "SO1", "PEREZ JUAN"], ["222", "S2", "ROJAS ANA"]]


async def main():
    # Texto seguro: una formula escrita como nombre no se ejecuta en la hoja.
    check("formula neutralizada", auditoria._celda("=IMPORTXML(1)"), "'=IMPORTXML(1)")
    check("texto normal intacto", auditoria._celda("  JUAN   PEREZ "), "JUAN PEREZ")
    check("vacio", auditoria._celda(None), "")

    check("roles legibles", auditoria.roles_texto([1, 8]), "Jefe de Área + Ve el rancho")
    check("diferencias: solo lo que cambio",
          auditoria.diferencias({"activo": True, "areas": ["A"]}, {"activo": False, "areas": ["A"]},
                                {"activo": "Activo", "areas": "Áreas"}), "Activo: Sí → No")
    check("diferencias: campo no enviado se ignora",
          auditoria.diferencias({"nombre": "X"}, {"nombre": None}, {"nombre": "Nombre"}), "Sin cambios en los datos")

    # Desglose de escrituras del rol (dia 1 = columna F).
    check("celda: columna H = dia 3", sheets_proxy._celdas_de("guardarCelda", {"fila": 2, "columna": "H", "valor": "M"}),
          [(2, 3, "M", "")])
    check("individual: columnas consecutivas",
          sheets_proxy._celdas_de("guardarIndividual", {"fila": 3, "colInicio": "F", "valores": '["M","N"]'}),
          [(3, 1, "M", ""), (3, 2, "N", "")])
    sheets_proxy.sheets_service = FakeSheets()
    detalle = await sheets_proxy._detalle_rol("guardarLoteCeldas", {"hoja": "ENERO 2027", "celdas": [
        {"fila": 2, "columna": "F", "valor": "MAÑANA"}, {"fila": 99, "columna": "G", "valor": "", "dni": "222"}]})
    check("lote: nombre por fila y por DNI (aunque la fila no coincida)", detalle,
          "2 celda(s). SO1 PEREZ JUAN: día 1 → MAÑANA; S2 ROJAS ANA: día 2 → (vacío)")

    # Cola: en orden, con el detalle diferido y reintento si Google falla.
    falso = FakeSheets(fallos=1)
    auditoria._sheets = falso

    async def detalle_tardio():
        return "detalle calculado"

    auditoria.registrar(U(), "Usuarios", "Creó usuario", "A")
    auditoria.registrar(U(), "Rol de servicio", "Modificó turnos", "B", detalle_tardio())
    auditoria.registrar(None, "Sesión", "Intento de ingreso fallido", "123")
    await asyncio.wait_for(auditoria._cola.join(), timeout=15)
    check("cola: las 3 filas se escribieron (una tras reintento)", len(falso.filas), 3)
    check("cola: en orden", [f[7] for f in falso.filas], ["A", "B", "123"])
    check("cola: detalle diferido", falso.filas[1][8], "detalle calculado")
    check("cola: quien y su rol", falso.filas[0][3:5], ["ADMIN PRUEBA", "4"])
    check("sin usuario: figura Sistema", falso.filas[2][3], "Sistema")

    fallos = RESULTADOS.count(False)
    print(f"\nRESULTADO: {len(RESULTADOS) - fallos}/{len(RESULTADOS)} pruebas OK")
    return 0 if fallos == 0 else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
