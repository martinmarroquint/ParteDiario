"""Metricas del panel del administrador (calculo puro, sin red).

Como correrlo:
    cd backend
    .\\venv\\Scripts\\python.exe tests\\test_metricas.py
"""
import sys
from pathlib import Path
from types import SimpleNamespace as NS

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.metricas import calcular, _fecha, _diagnosticos  # noqa: E402

RESULTADOS = []


def check(nombre, obtenido, esperado):
    ok = obtenido == esperado
    print(f"[{'OK ' if ok else 'MAL'}] {nombre}" + ("" if ok else f"\n      obtenido: {obtenido!r}\n      esperado: {esperado!r}"))
    RESULTADOS.append(ok)


CAB = ["FECHA_REGISTRO", "NOMBRE", "GRADO", "DNI", "AREA", "MEDICO", "ESPECIALIDAD", "INICIO", "FIN", "DIAS", "DIAGNOSTICO"]
DM = [
    CAB,
    ["", "PEREZ", "SO1", "111", "AREA A", "DR X", "Traumatología", "2026-03-02", "", "3", "S82.3 - Fractura | J04.0 - Laringitis"],
    ["", "PEREZ", "SO1", "0111", "AREA A", "DR X", "Traumatología", "2026-03-16", "", "1", "S82.3 - Fractura"],
    ["", "ROJAS", "S2", "222", "AREA B", "DR Y", "", "2026-07-08", "", "12", "texto libre sin codigo"],
    ["", "OTRO AÑO", "S2", "333", "AREA B", "DR Y", "", "2025-12-30", "", "5", ""],
]
EXOS = [{"dni": "222", "nombre": "ROJAS", "area": "AREA B", "desde": "2026-07-10", "dias": 15,
         "medico": "DR Y", "medico_especialidad": "Medicina General", "cie10": "M54.5 - Lumbago"}]


def sol(estado, mes, historial=(), tipo="CAMBIO INDIVIDUAL", creado="2026-03-01T08:00:00-05:00"):
    return NS(estado=estado, mes=mes, anio=2026, tipo_cambio=tipo, creado_en=creado, fecha_solicitud=creado,
              historial=list(historial))


SOLS = [
    sol("APROBADO", 3, [{"fecha": "2026-03-01T10:00:00-05:00", "aprobador_nombre": "JEFE"}]),
    sol("DESAPROBADO", 3, [{"fecha": "2026-03-02T08:00:00-05:00", "aprobador_nombre": "Sistema"}]),
    sol("CANCELADO", 4, tipo="INTERCAMBIO CON COMPAÑERO"),
]
CAMBIOS = [{"dni": "111", "nombre": "PEREZ", "area": "AREA A", "detalle": [
    {"tipo": "solicitud", "hoja": "MARZO", "fecha": ""},
    {"tipo": "directo", "hoja": "", "fecha": "14/10/2026"},
    {"tipo": "oficio", "hoja": "", "fecha": "ilegible"},
]}]


def main():
    check("fecha d/m/aaaa de la hoja CAMBIOS", _fecha("14/10/2026").isoformat(), "2026-10-14")
    check("diagnosticos: solo codigos CIE-10", _diagnosticos("S82.3 - Fractura | texto libre"), [("S82.3", "Fractura")])

    r = calcular(2026, DM, EXOS, SOLS, CAMBIOS)
    k = r["kpis"]
    check("descansos del anio (el de 2025 no cuenta)", k["descansos"], 3)
    check("personas distintas (DNI con cero a la izquierda = misma persona)", k["personas_descanso"], 2)
    check("dias de descanso", k["dias_descanso"], 16)
    check("mes pico", k["mes_pico_descansos"], 3)
    check("descansos por mes", [m["descansos"] for m in r["por_mes"]][:7], [0, 0, 2, 0, 0, 0, 1])
    check("personas en marzo", r["por_mes"][2]["personas_descanso"], 1)
    check("exoneraciones en julio", r["por_mes"][6]["exoneraciones"], 1)
    check("cambios por origen y mes", (r["por_mes"][2]["cambios_solicitud"], r["por_mes"][9]["cambios_directo"]), (1, 1))
    check("solo la solicitud aprobada cuenta como cambio (el directo no; el ilegible no se inventa)", k["cambios"], 1)
    check("el directo se informa aparte", sum(m["cambios_directo"] for m in r["por_mes"]), 1)
    check("lunes: 2 descansos empiezan en lunes", r["por_dia_semana"][0]["descansos"], 2)
    check("duraciones", [d["descansos"] for d in r["duraciones"]], [1, 1, 0, 1, 0])
    check("especialidad top", (r["especialidades"][0]["especialidad"], r["especialidades"][0]["descansos"]), ("Traumatología", 2))
    check("diagnostico top", (r["diagnosticos"][0]["codigo"], r["diagnosticos"][0]["descansos"]), ("S82.3", 2))
    check("CIE-10 de exoneracion", any(d["codigo"] == "M54.5" and d["exoneraciones"] == 1 for d in r["diagnosticos"]), True)
    check("vencida cuenta como no aprobada", k["tasa_aprobacion"], 50)
    check("mediana de resolucion (sin la vencida)", k["horas_resolucion"], 2.0)
    check("estados", {e["estado"]: e["total"] for e in r["solicitudes"]["por_estado"]}["VENCIDA"], 1)
    check("tipos", {t["tipo"]: t["total"] for t in r["solicitudes"]["por_tipo"]}["Intercambio"], 1)
    check("personal ordenado por dias", [p["nombre"] for p in r["personal"]], ["ROJAS", "PEREZ"])
    check("area con mas dias primero", r["areas"][0]["area"], "AREA B")
    check("medicos (ranking existente)", r["medicos"][0]["medico"], "DR Y")
    vacio = calcular(2027, DM, [], [], [])
    check("anio sin datos: ceros, sin errores", (vacio["kpis"]["descansos"], vacio["kpis"]["tasa_aprobacion"]), (0, None))

    fallos = RESULTADOS.count(False)
    print(f"\nRESULTADO: {len(RESULTADOS) - fallos}/{len(RESULTADOS)} pruebas OK")
    return 0 if fallos == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
