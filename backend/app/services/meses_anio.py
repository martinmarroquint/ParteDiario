"""Lectura de las pestanas de los meses de un anio (para reportes anuales).

Lee en paralelo (maximo 4 a la vez, para cuidar la cuota de Google Sheets)
solo las pestanas que existen, con cache de 5 minutos.
"""
from __future__ import annotations

import asyncio

from app.services.sheets_service import GoogleSheetsService
from app.utils.hojas import nombre_hoja

TTL_REPORTES = 300


async def leer_meses_del_anio(sheets: GoogleSheetsService, anio: int) -> tuple[dict[int, list], list[int]]:
    """Devuelve ({mes: filas de la pestana}, [meses sin pestana o ilegibles]).

    Lanza RuntimeError si existen pestanas pero no se pudo leer ninguna.
    """
    existentes = await sheets._get_sheet_ids()
    hojas = {m: nombre_hoja(m, anio) for m in range(1, 13)}
    disponibles = {m: h for m, h in hojas.items() if h in existentes}
    limite = asyncio.Semaphore(4)

    async def leer(mes: int, hoja: str):
        async with limite:
            try:
                return mes, await sheets.get_range(hoja, "A:AJ", ttl=TTL_REPORTES)
            except Exception:
                return mes, None

    leidos = dict(await asyncio.gather(*(leer(m, h) for m, h in disponibles.items())))
    meses = {m: filas for m, filas in leidos.items() if filas is not None}
    if disponibles and not meses:
        raise RuntimeError("No se pudieron leer los meses del rol")
    return meses, sorted(m for m in hojas if m not in meses)
