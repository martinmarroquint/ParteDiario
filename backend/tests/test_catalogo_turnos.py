"""Pruebas del catalogo unico de turnos (app/utils/turnos.py).

Uso (desde backend/):
    ./venv/Scripts/python.exe tests/test_catalogo_turnos.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.utils import turnos as T  # noqa: E402
from app.services.solicitud_service import _mismo_turno, _nombre_turno  # noqa: E402

ok = 0
total = 0


def check(nombre, obtenido, esperado):
    global ok, total
    total += 1
    bien = obtenido == esperado
    ok += bien
    print(f"[{'OK ' if bien else 'MAL'}] {nombre}: {obtenido!r}" + ("" if bien else f" (esperado {esperado!r})"))


print("\n=== CATALOGO ===")
cat = T.catalogo()
codigos = [t["codigo"] for t in cat]
check("sin codigos repetidos", len(codigos) == len(set(codigos)), True)
check("sin nombres repetidos", len({t['nombre'] for t in cat}) == len(cat), True)
check("incluye guardia (PD PN PM PT CD)", all(c in codigos for c in ["PD", "PN", "PM", "PT", "CD"]), True)
check("todos tienen colores", all(t["color"].startswith("#") and t["texto"].startswith("#") for t in cat), True)
check("catalogo() es copia (no se altera)", (cat.__setitem__(0, {}), T.catalogo()[0]["codigo"])[1], "M")

print("\n=== NOMBRE <-> CODIGO ===")
check("MAÑANA -> M", T.codigo_de_nombre("MAÑANA"), "M")
check("minusculas y espacios", T.codigo_de_nombre("  mañana "), "M")
check("sin tilde", T.codigo_de_nombre("MANANA"), "M")
check("texto de BD", T.codigo_de_nombre("LICENCIA POR FALLECIMIENTO DE CONYUGUE"), "LFC")
check("texto antiguo (alias)", T.codigo_de_nombre("LICENCIA FALLECIMIENTO CONYUGUE"), "LFC")
check("cumpleaños con 1 emoji", T.codigo_de_nombre("CUMPLEAÑOS 🥳"), "🎂")
check("cumpleaños con 4 emojis", T.codigo_de_nombre("CUMPLEAÑOS 🥳🥳🥳🥳"), "🎂")
check("clase de dia", T.codigo_de_nombre("CLASE DE DIA"), "CD")
check("desconocido -> None", T.codigo_de_nombre("TURNO INVENTADO"), None)
check("vacio -> None", T.codigo_de_nombre(""), None)
check("M -> MAÑANA", T.nombre_de_codigo("M"), "MAÑANA")
check("codigo en minuscula", T.nombre_de_codigo("pd"), "OFICIAL DE PERMANENCIA (DIURNO)")

print("\n=== HOJA BD ===")
bd = [["MAÑANA", "6"], ["Tarde", "7"], ["CUMPLEAÑOS 🥳", "1"], ["TURNO RARO", "4"],
      ["CUMPLEAÑOS 🥳🥳🥳🥳", "1"], ["", ""], ["FRANCO", "x"]]
r = T.turnos_desde_bd(bd)
por = {t["codigo"]: t for t in r}
check("BD manda en el nombre", por["T"]["nombre"], "Tarde")
check("BD manda en las horas", por["T"]["horas"], 7)
check("horas invalidas -> 0", por["F"]["horas"], 0)
check("alias repetido no duplica", sum(1 for t in r if t["codigo"] == "🎂"), 1)
check("desconocido: codigo generado", por.get("TUR", {}).get("nombre"), "TURNO RARO")
check("desconocido: color gris", por["TUR"]["color"], T.COLOR_DESCONOCIDO["color"])
check("BD manda: no se agregan turnos que BD no tiene", "CD" in por, False)
check("total = filas validas de BD", len(r), 5)
gen = T.turnos_desde_bd([["MAÑANITA", "6"]])
check("codigo generado no choca con uno real", gen[0]["codigo"] not in T.TURNO_NOMBRE, True)

print("\n=== TEXTO VIGENTE (BD) ===")
bd_nombres = ["MAÑANA", "LICENCIA POR FALLECIMIENTO DE CONYUGUE", "CUMPLEAÑOS 🥳🥳🥳🥳"]
check("minusculas -> texto de BD", T.texto_vigente("mañana", bd_nombres), "MAÑANA")
check("alias antiguo -> texto de BD", T.texto_vigente("LICENCIA FALLECIMIENTO CONYUGUE", bd_nombres),
      "LICENCIA POR FALLECIMIENTO DE CONYUGUE")
check("variante de cumpleaños -> texto de BD", T.texto_vigente("CUMPLEAÑOS 🥳", bd_nombres), "CUMPLEAÑOS 🥳🥳🥳🥳")
check("turno que no esta en BD -> None", T.texto_vigente("TARDE", bd_nombres), None)
check("BD vacia -> None", T.texto_vigente("MAÑANA", []), None)

print("\n=== SOLICITUDES ===")
check("_nombre_turno usa el catalogo", _nombre_turno("CD"), "CLASE DE DIA")
check("_nombre_turno sin turno", _nombre_turno("S/T"), "")
check("mismo turno: variantes de cumpleaños", _mismo_turno("CUMPLEAÑOS 🥳", "CUMPLEAÑOS 🥳🥳🥳🥳"), True)
check("mismo turno: mayusculas", _mismo_turno("Mañana", "MAÑANA"), True)
check("distinto turno", _mismo_turno("MAÑANA", "TARDE"), False)
check("textos desconocidos distintos", _mismo_turno("XYZ", "ABC"), False)
check("textos desconocidos iguales", _mismo_turno("xyz ", "XYZ"), True)

print(f"\nRESULTADO: {ok}/{total} pruebas OK")
sys.exit(0 if ok == total else 1)
