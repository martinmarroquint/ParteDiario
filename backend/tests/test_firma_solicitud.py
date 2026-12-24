"""Paso Direccion en el conducto regular y firma electronica de las decisiones.

Cubre (sin red ni hoja real):
  - Direccion entra como UN paso, despues de los jefes y antes del Admin,
    para cualquier area; solo si hay un usuario activo con ese cargo
  - solo un usuario con cargo Direccion firma ese paso
  - jefes y Direccion firman con contraseña; clave incorrecta no registra nada
  - el sello detecta contenido alterado, firmas alteradas y cadena rota
  - el Administrador solo registra (o devuelve por problema tecnico)

    cd backend
    .\\venv\\Scripts\\python.exe tests\\test_firma_solicitud.py
"""
import asyncio
import copy
import os
import sys
from pathlib import Path

os.environ.setdefault("JWT_SECRET", "x" * 32)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.solicitud_service import SolicitudService, _lima_hoy  # noqa: E402
from app.services.firma_solicitud import verificar  # noqa: E402
from app.models.solicitud import (  # noqa: E402
    Solicitud, Participante, ParticipanteCambio, SolicitudApprove, SolicitudReject,
)

RESULTADOS = []


def check(nombre, obtenido, esperado):
    ok = obtenido == esperado
    print(f"[{'OK ' if ok else 'FALLA'}] {nombre}: {obtenido!r} (esperado {esperado!r})")
    RESULTADOS.append(ok)


CAB = ["id_usuario", "nombre_completo", "email", "usuario", "hash", "salt", "rol", "areas_json"]
USUARIOS = [
    CAB,
    ["1", "SOLICITANTE", "s@x", "1", "h", "s", "usuario", '["AREA A"]'],
    ["2", "JEFE AREA", "a@x", "2", "h", "s", "1", '["AREA A"]'],
    ["5", "DIRECTOR", "d@x", "5", "h", "s", "direccion", "[]"],
]


class FakeSheets:
    def __init__(self, usuarios):
        self._usuarios = usuarios

    async def get_range(self, hoja, *a, **k):
        return self._usuarios if hoja == "USUARIOS_OCR" else []

    async def asegurar_hoja(self, *a, **k):
        return None


class U:
    def __init__(self, uid, nombre, roles, areas=(), clave="clave-ok"):
        self.id, self.nombre, self.roles, self.areas = uid, nombre, list(roles), list(areas)
        self.dni, self.usuario, self.grado = f"4000000{uid}", str(uid), ""
        self.password, self.salt, self.intentos_fallidos, self.bloqueado_hasta = clave, "", 0, ""


def nueva(cadena):
    return Solicitud(
        id="sol00001", solicitante_id=1, solicitante_nombre="SOLICITANTE", solicitante_grado="",
        fecha_solicitud="", estado="PENDIENTE", nivel_actual=cadena[0]["nivel"], area_solicitante="AREA A",
        tipo_cambio="CAMBIO INDIVIDUAL",
        participantes=[Participante(nombre="SOLICITANTE", dni="40000001", area="AREA A", fila=3,
                                    cambios=[ParticipanteCambio(dia=_lima_hoy().day + 2, turno_actual="M", turno_nuevo="T")])],
        motivo="motivo de prueba", pormenores="", hoja="", mes=_lima_hoy().month, anio=_lima_hoy().year,
        cadena=cadena, historial=[], creado_en="", actualizado_en="",
    )


async def main():
    svc = SolicitudService(FakeSheets(USUARIOS))
    usuarios = {
        2: U(2, "JEFE AREA", [1], ["AREA A"]),
        5: U(5, "DIRECTOR", [7, 6]),
        9: U(9, "ADMIN", [4]),
        3: U(3, "OTRO VISUALIZADOR", [6]),
    }

    async def por_id(uid):
        return usuarios.get(int(uid)) or U(int(uid), "SOLICITANTE", [0], ["AREA A"])
    svc.user_service.get_user_by_id = por_id

    # Contraseña: "clave-ok" es la buena (verify_password simulado).
    import app.services.auth_service as auth_mod
    auth_mod.verify_password = lambda plano, guardado, salt="": plano == guardado

    async def nada(*a, **k):
        return None
    svc.auth._escribir_seguro = nada

    async def sin_suplencias():
        return {}
    svc.suplencias.vigentes_por_titular = sin_suplencias
    guardado = {}

    async def guardar(s):
        guardado["s"] = copy.deepcopy(s)
    svc._update_solicitud = guardar

    async def aplicar(s, nombre=""):
        return []
    svc._aplicar_cambios = aplicar

    print("=== Direccion en la cadena ===")
    cadena = await svc._build_cadena_aprobacion("AREA A", excluir_user_id=1, excluir_nombre="SOLICITANTE")
    # Con Direccion, ella es el ultimo paso y su aprobacion aplica el cambio.
    check("orden: jefe -> Direccion (sin Admin)", [p["nivel"] for p in cadena], [1, 7])
    c_otra = await svc._build_cadena_aprobacion("OTRA AREA", excluir_user_id=1)
    check("Direccion tambien en otra area (sin jefes)", [p["nivel"] for p in c_otra], [7])
    sin_dir = SolicitudService(FakeSheets(USUARIOS[:3]))
    check("sin usuario Direccion no se agrega el paso",
          [p["nivel"] for p in await sin_dir._build_cadena_aprobacion("AREA A", excluir_user_id=1)], [1, 4])
    inactivo = USUARIOS[:3] + [["5", "DIRECTOR", "d@x", "5", "h", "s", "direccion", "[]", "", "", "", "", "FALSE"]]
    check("Direccion inactiva no entra",
          [p["nivel"] for p in await SolicitudService(FakeSheets(inactivo))._build_cadena_aprobacion("AREA A", excluir_user_id=1)], [1, 4])

    sol = nueva(cadena)
    svc.get_solicitud = lambda _id: _devolver(sol)

    print("\n=== firma de los jefes (contraseña) ===")
    try:
        await svc.aprobar_solicitud("sol00001", 2, SolicitudApprove(observaciones="Conforme"))
        check("sin contraseña: rechaza", "paso", "error")
    except ValueError as e:
        check("sin contraseña: rechaza", "contraseña" in str(e).lower(), True)
    try:
        await svc.aprobar_solicitud("sol00001", 2, SolicitudApprove(password="mala", observaciones="Conforme"))
        check("clave incorrecta: rechaza", "paso", "error")
    except ValueError:
        check("clave incorrecta: rechaza", True, True)
    check("clave incorrecta: no registra nada", len(sol.historial), 0)
    try:
        await svc.aprobar_solicitud("sol00001", 2, SolicitudApprove(password="clave-ok", observaciones="  "))
        check("aprobar sin pormenores: rechaza", "paso", "error")
    except ValueError as e:
        check("aprobar sin pormenores: rechaza", "pormenores" in str(e), True)
    check("sin pormenores: no registra nada", len(sol.historial), 0)

    await svc.aprobar_solicitud("sol00001", 2, SolicitudApprove(password="clave-ok", observaciones="Conforme"), {"ip": "10.0.0.2", "agente": "test"})
    f1 = sol.historial[-1]["firma"]
    check("jefe firmo con contraseña", f1["metodo"], "contraseña")
    check("los pormenores quedan en el historial", sol.historial[-1]["observaciones"], "Conforme")
    check("cargo del firmante", f1["cargo"], "Jefe de Área")
    check("primera firma sin anterior", f1["hash_anterior"], "")
    check("codigo de 10 caracteres", len(f1["codigo"]), 10)
    check("paso actual: Direccion", svc._paso_actual(sol)["nivel"], 7)

    print("\n=== paso Direccion ===")
    check("un visualizador comun NO firma Direccion", svc._puede_actuar(sol, usuarios[3]), False)
    check("el admin NO se salta Direccion", svc._puede_actuar(sol, usuarios[9]), False)
    check("el usuario Direccion SI", svc._puede_actuar(sol, usuarios[5]), True)
    await svc.aprobar_solicitud("sol00001", 5, SolicitudApprove(password="clave-ok", observaciones="Autorizado"))
    f2 = sol.historial[-1]["firma"]
    check("Direccion firma con contraseña", (f2["metodo"], f2["cargo"]), ("contraseña", "Dirección"))
    check("firma encadenada a la anterior", f2["hash_anterior"], f1["sello"])

    check("Direccion aprueba y aplica: solicitud aprobada", sol.estado, "APROBADO")

    print("\n=== Administrador: solo cierra si no hay Direccion ===")
    sol_adm = nueva([{"nombre": "JEFE", "nivel": 1, "user_id": 2}, {"nombre": "Administrador", "nivel": 4, "user_id": 0}])
    sol_adm.historial.append({"accion": "APROBADO", "aprobador_id": 2, "nivel": 1, "fecha": "2026-01-01T00:00:00-05:00"})
    svc.get_solicitud = lambda _id: _devolver(sol_adm)
    await svc.aprobar_solicitud("sol00001", 9, SolicitudApprove(observaciones="Registrado"))
    ult = sol_adm.historial[-1]
    check("admin registra con su sesion", (ult["firma"]["metodo"], ult.get("registro")), ("sesion", True))
    check("solicitud aprobada por el admin", sol_adm.estado, "APROBADO")

    print("\n=== solicitudes en curso con la regla anterior ===")
    vieja = nueva([{"nombre": "JEFE AREA", "nivel": 1, "user_id": 2}, {"nombre": "Dirección", "nivel": 7, "user_id": 0},
                   {"nombre": "Administrador", "nivel": 4, "user_id": 0}])
    await svc._resincronizar_cadena(vieja)
    check("aun en el jefe: pierde el paso del Admin", [p["nivel"] for p in vieja.cadena], [1, 7])
    esperando = nueva([{"nombre": "JEFE AREA", "nivel": 1, "user_id": 2}, {"nombre": "Dirección", "nivel": 7, "user_id": 0},
                       {"nombre": "Administrador", "nivel": 4, "user_id": 0}])
    esperando.historial += [{"accion": "APROBADO", "aprobador_id": 2, "nivel": 1}, {"accion": "APROBADO", "aprobador_id": 5, "nivel": 7}]
    await svc._resincronizar_cadena(esperando)
    check("Direccion ya aprobo: el Admin la cierra (no queda huerfana)", [p["nivel"] for p in esperando.cadena], [1, 7, 4])

    print("\n=== verificacion ===")
    v = verificar(sol)
    check("todas las firmas validas", (v["valida"], len(v["firmas"])), (True, 2))

    alterada = copy.deepcopy(sol)
    alterada.participantes[0].cambios[0].turno_nuevo = "N"
    check("contenido alterado: se detecta", verificar(alterada)["valida"], False)
    check("contenido alterado: sello sigue ok", verificar(alterada)["firmas"][0]["sello_ok"], True)

    falsa = copy.deepcopy(sol)
    falsa.historial[0]["firma"]["firmante_nombre"] = "OTRA PERSONA"
    check("firmante cambiado: sello invalido", verificar(falsa)["firmas"][0]["sello_ok"], False)

    sin_una = copy.deepcopy(sol)
    del sin_una.historial[0]
    check("firma borrada: se rompe la cadena", verificar(sin_una)["firmas"][0]["cadena_ok"], False)

    print("\n=== devolucion tecnica del Administrador ===")
    sol2 = nueva([{"nombre": "Administrador", "nivel": 4, "user_id": 0}])
    svc.get_solicitud = lambda _id: _devolver(sol2)
    await svc.rechazar_solicitud("sol00001", 9, SolicitudReject(motivo_rechazo="el turno ya cambió"))
    check("admin devuelve por problema tecnico", sol2.historial[-1].get("devolucion_tecnica"), True)

    print("\n=== arbol de jefaturas (conducto regular por area) ===")

    class FakeArbol(FakeSheets):
        async def get_range(self, hoja, *a, **k):
            if hoja == "USUARIOS_OCR":
                return self._usuarios
            return [["AREA"], ["AREA A"], ["AREA B"], ["SIN_SERVICIO"]]  # rol del mes (col D)

    arbol_usuarios = [
        CAB,
        ["2", "JEFE AREA", "a@x", "2", "h", "s", "1", '["AREA A", "AREA FANTASMA"]'],
        ["3", "OTRO JEFE AREA", "b@x", "3", "h", "s", "1", '["AREA A"]'],
        ["4", "JEFE SIN AREAS", "c@x", "4", "h", "s", "2", "[]"],
        ["6", "JEFE BAJA", "e@x", "6", "h", "s", "3", '["AREA A"]', "", "", "", "", "FALSE"],
    ]
    arbol = await SolicitudService(FakeArbol(arbol_usuarios)).conducto_regular()
    por_area = {a["area"]: a for a in arbol["areas"]}
    tipos = lambda area: sorted({x["tipo"] for x in por_area[area]["alertas"]})  # noqa: E731
    check("areas: las del rol + las de los jefes", sorted(por_area), ["AREA A", "AREA B", "AREA FANTASMA"])
    check("AREA A: dos jefes de area + jefe inactivo", tipos("AREA A"), ["jefe_inactivo", "varios_mismo_nivel"])
    check("AREA A: conducto real (inactivo fuera)", [p["nivel"] for p in por_area["AREA A"]["conducto"]], [1, 1, 4])
    check("AREA B: sin jefes", tipos("AREA B"), ["sin_jefes"])
    check("AREA FANTASMA: no esta en el rol", "area_no_en_rol" in tipos("AREA FANTASMA"), True)
    check("SIN_SERVICIO no es un area", "SIN_SERVICIO" in por_area, False)
    check("sin Direccion: alerta general", [x["tipo"] for x in arbol["alertas_generales"]], ["sin_direccion"])
    check("jefe sin areas detectado", any(x["tipo"] == "jefe_sin_areas" and x["user_id"] == 4 for x in arbol["alertas_usuarios"]), True)

    fallos = RESULTADOS.count(False)
    print(f"\nRESULTADO: {len(RESULTADOS) - fallos}/{len(RESULTADOS)} pruebas OK")
    return 0 if fallos == 0 else 1


async def _devolver(x):
    return x


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
