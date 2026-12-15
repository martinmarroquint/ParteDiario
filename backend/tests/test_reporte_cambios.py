"""Reporte anual de cambios de turno (app/services/reporte_cambios.py).

Uso (desde backend/):
    ./venv/Scripts/python.exe tests/test_reporte_cambios.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.models.solicitud import Participante, ParticipanteCambio, Solicitud  # noqa: E402
from app.services.reporte_cambios import calcular_cambios, indice_padron  # noqa: E402

FALLAS = []
TOTAL = 0


def check(nombre, obtenido, esperado):
    global TOTAL
    TOTAL += 1
    ok = obtenido == esperado
    if not ok:
        FALLAS.append(nombre)
    print(f"[{'OK ' if ok else 'MAL'}] {nombre}: {obtenido!r}" + ("" if ok else f" (esperado {esperado!r})"))


PADRON = [["DNI", "GRADO", "APELLIDOS Y NOMBRES", "AREA"],
          ["111", "S1 PNP", "PEREZ, ANA", "AREA X"],
          ["222", "CAP SPNP", "ROJAS, LUIS", "AREA Y"],
          ["333", "S2 PNP", "GARCIA, JUAN", "AREA X"],
          ["444", "S3 PNP", "GARCIA, JUAN", "AREA Y"]]          # homonimo
P = indice_padron(PADRON)


def sol(id_, estado, anio, partes):
    return Solicitud(
        id=id_, solicitante_id=1, solicitante_nombre="X", fecha_solicitud=f"{anio}-01-05", estado=estado,
        nivel_actual=1, area_solicitante="AREA X", tipo_cambio="INTERCAMBIO", motivo="motivo largo", hoja="ENERO 2027",
        mes=1, anio=anio,
        participantes=[Participante(nombre=n, dni=d, area="AREA X", cambios=[
            ParticipanteCambio(dia=x, turno_actual="M", turno_nuevo="F") for x in dias]) for n, d, dias in partes])


solicitudes = [
    sol("a1", "APROBADO", 2027, [("PEREZ, ANA", "111", [3, 4]), ("ROJAS, LUIS", "222", [3, 4])]),
    sol("a2", "APROBADO", 2027, [("PEREZ, ANA", "", [10])]),          # sin DNI: se cruza por nombre
    sol("a3", "PENDIENTE", 2027, [("PEREZ, ANA", "111", [12])]),      # no cuenta
    sol("a4", "DESAPROBADO", 2027, [("PEREZ, ANA", "111", [13])]),    # no cuenta
    sol("a5", "APROBADO", 2026, [("PEREZ, ANA", "111", [14])]),       # otro anio
]
ENC = ["FECHA", "HORA", "RESPONSABLE", "TRABAJADOR", "DIA", "TURNO_ANTERIOR", "TURNO_NUEVO", "TIPO", "AREA",
       "HOJA", "DNI", "DOCUMENTO", "MOTIVO"]
cambios = [ENC,
           # Un oficio que cambia 3 dias = 1 cambio de 3 dias
           ["2/1/2027", "10:00", "ADMIN", "S1 PNP PEREZ, ANA", "5", "MAÑANA", "FRANCO", "CAMBIO_POR_OFICIO", "AREA X", "FEBRERO 2027", "111", "OF-12", "salud"],
           ["2/1/2027", "10:00", "ADMIN", "S1 PNP PEREZ, ANA", "6", "MAÑANA", "FRANCO", "CAMBIO_POR_OFICIO", "AREA X", "FEBRERO 2027", "111", "OF-12", "salud"],
           ["2/1/2027", "10:00", "ADMIN", "S1 PNP PEREZ, ANA", "7", "MAÑANA", "FRANCO", "CAMBIO_POR_OFICIO", "AREA X", "FEBRERO 2027", "111", "OF-12", "salud"],
           # Otro oficio el mismo dia = otro cambio
           ["2/1/2027", "11:00", "ADMIN", "S1 PNP PEREZ, ANA", "9", "MAÑANA", "TARDE", "CAMBIO_POR_OFICIO", "AREA X", "FEBRERO 2027", "111", "OF-13", ""],
           # Registro antiguo sin HOJA ni DNI: anio por fecha, persona por "GRADO NOMBRE"
           ["14/10/2027 22:00:00", "13:41", "ADMIN", "CAP SPNP ROJAS, LUIS", "24", "FRANCO", "MAÑANA", "CAMBIO_MANUAL_MODAL", "AREA Y"],
           # Homonimo sin DNI: no se adivina (queda por nombre)
           ["3/3/2027", "09:00", "ADMIN", "GARCIA, JUAN", "2", "F", "M", "CAMBIO_MANUAL_MODAL", "AREA X"],
           # SOLICITUD_APROBADA en CAMBIOS no se cuenta otra vez
           ["5/1/2027", "09:00", "ADMIN", "S1 PNP PEREZ, ANA", "3", "M", "F", "SOLICITUD_APROBADA", "AREA X", "ENERO 2027"],
           # Otro anio
           ["8/31/2026", "09:00", "ADMIN", "S1 PNP PEREZ, ANA", "1", "M", "F", "CAMBIO_MANUAL_MODAL", "AREA X"]]

r = calcular_cambios(2027, solicitudes, cambios, P)
por = {p["dni"] or p["nombre"]: p for p in r}

print("\n=== CONTEO ===")
ana = por["111"]
check("solicitudes aprobadas del anio (incluye la sin DNI)", (ana["solicitudes"], ana["dias_solicitud"]), (2, 3))
check("oficios agrupados por documento", (ana["oficios"], ana["dias_oficio"]), (2, 4))
check("total de cambios y dias", (ana["total"], ana["total_dias"]), (4, 7))
check("referencia del oficio", sorted(d["referencia"] for d in ana["detalle"] if d["tipo"] == "oficio"), ["OF-12", "OF-13"])
luis = por["222"]
check("intercambio cuenta para los dos", luis["solicitudes"], 1)
check("registro antiguo: por fecha y GRADO NOMBRE", (luis["directos"], luis["dias_directo"]), (1, 1))
check("homonimo no se asigna a ningun DNI", ("333" in por, "444" in por, "GARCIA, JUAN" in por), (False, False, True))
check("datos del padron", (ana["grado"], ana["area"]), ("S1 PNP", "AREA X"))
check("orden: mas cambios primero", r[0]["dni"], "111")
check("otro anio no se cuenta", calcular_cambios(2026, solicitudes, cambios, P)[0]["total"], 2)

print(f"\nRESULTADO: {TOTAL - len(FALLAS)}/{TOTAL} pruebas OK")
sys.exit(1 if FALLAS else 0)
