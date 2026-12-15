"""Ejecuta todas las baterias de pruebas (tests/test_*.py) y resume.

No usan Google Sheets real ni credenciales: trabajan con hojas simuladas.
Termina con codigo 1 si alguna bateria falla (asi lo detecta GitHub Actions).

Uso (desde backend/):
    ./venv/Scripts/python.exe tests/correr_todo.py
"""
import os
import subprocess
import sys
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
entorno = dict(os.environ, PYTHONIOENCODING="utf-8")
# Las pruebas no firman tokens reales, pero la configuracion exige el valor.
entorno.setdefault("JWT_SECRET", "solo-para-pruebas-" + "x" * 32)

fallidas = []
for prueba in sorted((RAIZ / "tests").glob("test_*.py")):
    inicio = time.time()
    r = subprocess.run([sys.executable, str(prueba)], cwd=RAIZ, env=entorno,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    resumen = next((l for l in reversed(r.stdout.splitlines()) if l.startswith("RESULTADO")), "sin resumen")
    estado = "OK " if r.returncode == 0 else "MAL"
    print(f"[{estado}] {prueba.name:<32} {resumen}  ({time.time() - inicio:.1f}s)")
    if r.returncode != 0:
        fallidas.append(prueba.name)
        detalle = [l for l in r.stdout.splitlines() if l.startswith("[MAL]")]
        print("\n".join("      " + l for l in detalle[:20]) or "")
        if r.stderr.strip():
            print("      " + "\n      ".join(r.stderr.strip().splitlines()[-8:]))

print(f"\n{'TODAS LAS BATERIAS OK' if not fallidas else 'FALLARON: ' + ', '.join(fallidas)}")
sys.exit(1 if fallidas else 0)
