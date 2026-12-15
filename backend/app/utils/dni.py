"""Comparacion de DNI tolerante a ceros a la izquierda.

En el libro hay DNIs que perdieron el 0 inicial (la hoja los trato como
numero): '02429638' en una pestana y '2429638' en otra o en la cuenta del
usuario. Como texto exacto parecian personas distintas: alguien podia no
encontrar su fila en "Mi rol" o aparecer partido en dos en un reporte.

Regla unica: un DNI numerico se compara sin ceros a la izquierda; uno con
letras (carnet de extranjeria) se compara en mayusculas, tal cual.
"""
from __future__ import annotations


def norm_dni(valor) -> str:
    """'02429638' -> '2429638'; ' ab123 ' -> 'AB123'; '' -> ''."""
    t = str(valor or "").strip().upper()
    if t.isdigit():
        return t.lstrip("0") or "0"
    return t


def mismo_dni(a, b) -> bool:
    """True si ambos tienen DNI y es el mismo (ignorando ceros a la izquierda)."""
    na, nb = norm_dni(a), norm_dni(b)
    return bool(na) and na == nb
