from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.requests import Request


def _ip_cliente(request: Request) -> str:
    """IP real del usuario.

    Detras de Cloudflare Tunnel todas las peticiones llegan desde la misma
    IP local (cloudflared), asi que con get_remote_address TODOS los usuarios
    compartian el mismo limite (ej. 60 logins/minuto para todo el hospital).
    Cloudflare envia la IP real en CF-Connecting-IP.
    """
    ip = request.headers.get("cf-connecting-ip")
    if not ip:
        xff = request.headers.get("x-forwarded-for", "")
        ip = xff.split(",")[0].strip() if xff else ""
    return ip or get_remote_address(request)


limiter = Limiter(key_func=_ip_cliente)
