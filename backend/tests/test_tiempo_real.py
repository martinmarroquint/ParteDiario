"""Pruebas del guardado y el tiempo real del rol.

- Long-poll de /sheets/estado-cambios: responde en cuanto hay un cambio.
- Toda escritura avisa el cambio DESPUES de que Apps Script termina (no solo
  antes), para que nadie se quede con el dato viejo.
- Un guardado de celdas sin confirmacion de Apps Script es error (el panel
  reintenta), no "probablemente exitoso".

Sin red ni hoja real (stubs). Como correrlo:
    cd backend
    .\\venv\\Scripts\\python.exe tests\\test_tiempo_real.py

Sale con codigo 0 si todo pasa y 1 si algo falla.
"""
import asyncio
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("JWT_SECRET", "x" * 32)

import httpx  # noqa: E402

from app.routers import sheets_proxy  # noqa: E402
from app.services.sheets_service import GoogleSheetsService  # noqa: E402

FALLAS = []
TOTAL = 0


def check(nombre, obtenido, esperado):
    global TOTAL
    TOTAL += 1
    ok = obtenido == esperado
    print(f"[{'OK ' if ok else 'FALLA'}] {nombre}: {obtenido!r}" + ("" if ok else f" (esperado {esperado!r})"))
    if not ok:
        FALLAS.append(nombre)


HOJA = "DICIEMBRE 2026"


async def _heartbeat_fijo(*_a, **_k):
    return [["2026-12-06T10:00:00Z"]]


async def probar_long_poll():
    sheets_proxy.sheets_service.get_range = _heartbeat_fijo

    r = await sheets_proxy.estado_cambios(hoja=HOJA, desde="", esperar=0, current_user=None)
    token = r["token"]
    check("token inicial con contador|heartbeat", "|" in token, True)

    # Sin cambios: espera hasta agotar el tiempo y devuelve el mismo token.
    t0 = time.monotonic()
    r = await sheets_proxy.estado_cambios(hoja=HOJA, desde=token, esperar=1, current_user=None)
    dur = time.monotonic() - t0
    check("sin cambios: mismo token", r["token"], token)
    check("sin cambios: retiene ~1 s", 0.9 <= dur < 2.0, True)

    # Con un cambio a mitad de la espera: responde enseguida con token nuevo.
    async def escribir_luego():
        await asyncio.sleep(0.4)
        GoogleSheetsService.marcar_cambio(HOJA)

    t0 = time.monotonic()
    tarea = asyncio.create_task(escribir_luego())
    r = await sheets_proxy.estado_cambios(hoja=HOJA, desde=token, esperar=10, current_user=None)
    dur = time.monotonic() - t0
    await tarea
    check("con cambio: token distinto", r["token"] != token, True)
    check("con cambio: responde en < 1.5 s (no espera los 10 s)", dur < 1.5, True)

    # Un cambio en OTRA pestana no despierta a quien mira esta.
    token = r["token"]
    async def escribir_otra():
        await asyncio.sleep(0.2)
        GoogleSheetsService.marcar_cambio("NOVIEMBRE")
    tarea = asyncio.create_task(escribir_otra())
    r = await sheets_proxy.estado_cambios(hoja=HOJA, desde=token, esperar=1, current_user=None)
    await tarea
    check("cambio en otra pestana: mismo token", r["token"], token)


async def probar_aviso_despues_de_escribir():
    svc = GoogleSheetsService()
    svc.apps_script_url = "https://script.google.com/macros/s/x/exec"
    versiones = {}

    async def enviar_ok(action, body, es_escritura):
        versiones["durante"] = GoogleSheetsService.version(HOJA)
        await asyncio.sleep(0.05)
        return {"success": True, "actualizadas": 1}

    svc._enviar_apps_script = enviar_ok
    antes = GoogleSheetsService.version(HOJA)
    await svc._apps_script_action("guardarLoteCeldas", {"hoja": HOJA, "celdas": [{"fila": 2, "columna": "F", "valor": "M"}]})
    despues = GoogleSheetsService.version(HOJA)
    check("aviso antes de escribir (+1)", versiones["durante"], antes + 1)
    check("aviso otra vez despues de escribir (+2)", despues, antes + 2)

    # Una lectura cacheada mientras se escribia se descarta al terminar.
    GoogleSheetsService._cache_set((HOJA, "A:AJ"), [["viejo"]])

    async def enviar_y_cachear(action, body, es_escritura):
        GoogleSheetsService._cache_set((HOJA, "A:AJ"), [["leido durante la escritura"]])
        return {"success": True}

    svc._enviar_apps_script = enviar_y_cachear
    await svc._apps_script_action("guardarCelda", {"hoja": HOJA, "fila": 2, "columna": "F", "valor": "M"})
    check("cache de la hoja invalidada tras escribir", GoogleSheetsService._cache_get((HOJA, "A:AJ")), None)

    # Aunque Apps Script falle, el aviso posterior tambien ocurre.
    async def enviar_falla(action, body, es_escritura):
        raise RuntimeError("Apps Script: caido")

    svc._enviar_apps_script = enviar_falla
    antes = GoogleSheetsService.version(HOJA)
    try:
        await svc._apps_script_action("guardarLoteCeldas", {"hoja": HOJA, "celdas": []})
    except RuntimeError:
        pass
    check("con error tambien avisa antes y despues (+2)", GoogleSheetsService.version(HOJA), antes + 2)


async def probar_sin_confirmacion_es_error():
    svc = GoogleSheetsService()
    svc.apps_script_url = "https://script.google.com/macros/s/x/exec"

    class ClienteCaido:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, *a, **k):
            raise httpx.ReadTimeout("timeout")

    original = httpx.AsyncClient
    httpx.AsyncClient = ClienteCaido
    try:
        try:
            await svc._apps_script_action("guardarLoteCeldas", {"hoja": HOJA, "celdas": [{"fila": 2, "columna": "F", "valor": "M"}]})
            resultado = "devolvio exito"
        except RuntimeError:
            resultado = "error -> el panel reintenta"
        check("guardarLoteCeldas sin confirmacion", resultado, "error -> el panel reintenta")

        # Acciones no idempotentes conservan el comportamiento anterior.
        r = await svc._apps_script_action("registrarDescansoMedico", {"datos": {}})
        check("registrarDescansoMedico sin confirmacion (sin cambios)", r.get("status"), "probablemente_exitoso")
    finally:
        httpx.AsyncClient = original


async def probar_edicion_manual_en_sheets():
    print()
    print("=== EDICION MANUAL EN GOOGLE SHEETS (fuera de la app) ===")
    estado = {"hb": "2026-12-14T10:00:00Z"}

    async def heartbeat(*_a, **_k):
        return [[estado["hb"]]]

    original = sheets_proxy.sheets_service.get_range
    sheets_proxy.sheets_service.get_range = heartbeat
    sheets_proxy._HEARTBEAT_VISTO.clear()
    try:
        r = await sheets_proxy.estado_cambios(hoja=HOJA, desde="", esperar=0, current_user=None)
        token = r["token"]
        # El backend tiene la hoja del mes en memoria (dato viejo)
        GoogleSheetsService._cache_set((HOJA, "A:AJ"), [["viejo"]])
        # Alguien edita a mano: el onEdit del Apps Script cambia CONFIG!F2
        estado["hb"] = "2026-12-14T10:05:00Z"
        t0 = time.monotonic()
        r = await sheets_proxy.estado_cambios(hoja=HOJA, desde=token, esperar=3, current_user=None)
        check("edicion manual: el token cambia", r["token"] != token, True)
        check("edicion manual: aviso inmediato", time.monotonic() - t0 < 1.5, True)
        check("edicion manual: se descarta la copia vieja de la hoja",
              GoogleSheetsService._cache_get((HOJA, "A:AJ")), None)
        # Sin nuevas ediciones no se vuelve a invalidar
        GoogleSheetsService._cache_set((HOJA, "A:AJ"), [["nuevo"]])
        await sheets_proxy.estado_cambios(hoja=HOJA, desde="", esperar=0, current_user=None)
        check("sin cambios: la copia se conserva", GoogleSheetsService._cache_get((HOJA, "A:AJ")), [["nuevo"]])
    finally:
        sheets_proxy.sheets_service.get_range = original


async def main():
    await probar_long_poll()
    await probar_edicion_manual_en_sheets()
    await probar_aviso_despues_de_escribir()
    await probar_sin_confirmacion_es_error()


if __name__ == "__main__":
    asyncio.run(main())
    print(f"\nRESULTADO: {TOTAL - len(FALLAS)}/{TOTAL} pruebas OK")
    sys.exit(1 if FALLAS else 0)
