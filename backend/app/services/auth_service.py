from datetime import datetime, timedelta
from typing import Optional
import logging

from app.services.sheets_service import GoogleSheetsService
from app.services.user_service import UserService
from app.utils.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    hash_password_bcrypt,
    hash_password_sha256,
    verify_password,
    generate_temp_password,
    generate_salt,
)

from fastapi import HTTPException, status

logger = logging.getLogger(__name__)

# Account lockout settings
MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 30


class AuthService:
    
    def __init__(self, sheets_service: GoogleSheetsService):
        self.sheets = sheets_service
        self.user_service = UserService(sheets_service)
    
    async def _escribir_seguro(self, user_id: int, campo: str, valor: str) -> None:
        """Escritura de contadores de login que no debe tumbar el login.

        Si Apps Script falla al resetear/incrementar intentos, el usuario con
        la clave correcta igual debe poder entrar (antes recibia un error 500).
        """
        try:
            await self.user_service.update_user_field(user_id, campo, valor)
        except Exception as e:
            logger.warning(f"Login: no se pudo actualizar {campo} de user_id={user_id}: {e}")

    async def verificar_clave_firma(self, user, password: str) -> None:
        """Comprueba la contraseña al FIRMAR una decision (solicitudes).

        Comparte el contador de intentos y el bloqueo del login: no sirve para
        adivinar la clave. Lanza PermissionError (bloqueada) o ValueError
        (incorrecta); nunca 401, para no cerrar la sesion del usuario.
        """
        if not password:
            raise ValueError("Escriba su contraseña para firmar.")
        bloqueado_hasta = getattr(user, 'bloqueado_hasta', '') or ''
        if bloqueado_hasta:
            try:
                limite = datetime.fromisoformat(bloqueado_hasta.replace('Z', '+00:00'))
                if datetime.now(limite.tzinfo) < limite:
                    raise PermissionError("Cuenta bloqueada por intentos fallidos. Intente más tarde.")
            except (ValueError, TypeError):
                pass
        salt = getattr(user, 'salt', '') or ''
        if verify_password(password, user.password, salt):
            if int(getattr(user, 'intentos_fallidos', 0) or 0) > 0:
                await self._escribir_seguro(user.id, "intentos_fallidos", "0")
            return
        intentos = int(getattr(user, 'intentos_fallidos', 0) or 0) + 1
        await self._escribir_seguro(user.id, "intentos_fallidos", str(intentos))
        if intentos >= MAX_FAILED_ATTEMPTS:
            hasta = datetime.utcnow() + timedelta(minutes=LOCKOUT_MINUTES)
            await self._escribir_seguro(user.id, "bloqueado_hasta", hasta.isoformat())
            raise PermissionError(f"Cuenta bloqueada por intentos fallidos. Intente en {LOCKOUT_MINUTES} minutos.")
        raise ValueError("Contraseña incorrecta: la firma no se registró.")

    async def login(self, usuario: str, password: str) -> dict:
        """Authenticate user and return JWT token."""
        try:
            user = await self.user_service.get_user_by_usuario(usuario)
        except RuntimeError:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="El servidor esta ocupado en este momento. Intente de nuevo en unos segundos.",
                headers={"Retry-After": "5"},
            )
        
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Credenciales invalidas"
            )
        
        if not user.activo:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Usuario desactivado. Contacte al administrador."
            )
        
        # CHECK ACCOUNT LOCKOUT
        intentos_fallidos = int(getattr(user, 'intentos_fallidos', 0) or 0)
        bloqueado_hasta = getattr(user, 'bloqueado_hasta', '') or ''
        
        if bloqueado_hasta:
            try:
                lockout_time = datetime.fromisoformat(bloqueado_hasta.replace('Z', '+00:00'))
                if datetime.now(lockout_time.tzinfo) < lockout_time:
                    remaining = (lockout_time - datetime.now(lockout_time.tzinfo)).seconds // 60 + 1
                    raise HTTPException(
                        status_code=status.HTTP_423_LOCKED,
                        detail=f"Cuenta bloqueada por multiples intentos fallidos. Intente nuevamente en {remaining} minutos."
                    )
                else:
                    # Lockout expired — reset counters
                    await self._escribir_seguro(user.id, "intentos_fallidos", "0")
                    await self._escribir_seguro(user.id, "bloqueado_hasta", "")
                    intentos_fallidos = 0
            except (ValueError, TypeError):
                # Invalid date format — clear it
                await self._escribir_seguro(user.id, "bloqueado_hasta", "")
                intentos_fallidos = 0
        
        # Get the salt from the sheet (needed for SHA-256 format)
        salt = getattr(user, 'salt', '') or ''
        
        if not verify_password(password, user.password, salt):
            # INCREMENT FAILED ATTEMPTS
            intentos_fallidos += 1
            await self._escribir_seguro(user.id, "intentos_fallidos", str(intentos_fallidos))
            
            if intentos_fallidos >= MAX_FAILED_ATTEMPTS:
                lockout_until = datetime.utcnow() + timedelta(minutes=LOCKOUT_MINUTES)
                await self._escribir_seguro(user.id, "bloqueado_hasta", lockout_until.isoformat())
                logger.warning(f"Account locked for {user.usuario} after {MAX_FAILED_ATTEMPTS} failed attempts")
                raise HTTPException(
                    status_code=status.HTTP_423_LOCKED,
                    detail=f"Cuenta bloqueada por multiples intentos fallidos. Intente nuevamente en {LOCKOUT_MINUTES} minutos."
                )
            
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Credenciales invalidas"
            )
        
        # SUCCESS — reset failed attempts
        if intentos_fallidos > 0:
            await self._escribir_seguro(user.id, "intentos_fallidos", "0")
            await self._escribir_seguro(user.id, "bloqueado_hasta", "")
        
        # TRANSPARENT MIGRATION: If password is SHA-256, re-hash with bcrypt
        # This migrates existing users without requiring a password reset
        if not user.password.startswith('$2'):
            try:
                new_bcrypt_hash = hash_password_bcrypt(password)
                await self.user_service.update_user_field(user.id, "password", new_bcrypt_hash)
                await self.user_service.update_user_field(user.id, "salt", "")
                logger.info(f"Password migrated to bcrypt for user {user.usuario}")
            except Exception as e:
                logger.warning(f"Failed to migrate password for {user.usuario}: {e}")
                # Don't fail login if migration fails — just log it
        
        # Determine primary role. El visualizador (6) NO debe tapar un rol de
        # jefe: un usuario [2, 6] sigue siendo jefe de departamento.
        # Direccion (7) tampoco: ve como visualizador y solo firma su paso.
        roles_efectivos = ([r for r in user.roles if r not in (6, 7, 8)]
                           or [r for r in user.roles if r not in (7, 8)])
        rol_principal = max(roles_efectivos) if roles_efectivos else (6 if 7 in user.roles else 0)
        
        token_data = {
            "sub": str(user.id),
            "usuario": user.usuario,
            "rol_principal": rol_principal,
            "roles": user.roles,
            "areas": user.areas,
        }
        
        token = create_access_token(token_data)
        
        return {
            "token": token,
            "user": {
                "id": user.id,
                "nombre": user.nombre,
                "usuario": user.usuario,
                "correo": user.correo,
                "rol_principal": rol_principal,
                "roles": user.roles,
                "areas": user.areas,
                "areas_consulta": user.areas_consulta,
                "requiere_cambio_password": user.requiere_cambio_password,
            }
        }
    
    async def change_password(self, user_id: int, current_password: str, new_password: str) -> dict:
        """Change user password."""
        user = await self.user_service.get_user_by_id(user_id)
        
        if user is None:
            raise HTTPException(status_code=404, detail="Usuario no encontrado")
        
        # Get the salt from the sheet
        salt = getattr(user, 'salt', '') or ''
        
        if not verify_password(current_password, user.password, salt):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Contrasena actual incorrecta"
            )
        
        # bcrypt — secure password hashing
        new_hash = hash_password_bcrypt(new_password)
        
        await self.user_service.update_user_field(user_id, "password", new_hash)
        # Clear salt field since bcrypt stores it in the hash
        await self.user_service.update_user_field(user_id, "salt", "")
        
        # Clear the "must change password" flag
        if user.requiere_cambio_password:
            await self.user_service.update_user_field(user_id, "requiere_cambio_password", "FALSE")
        
        return {"message": "Contrasena actualizada correctamente"}
    
    async def reset_password_admin(self, user_id: int, password: Optional[str] = None) -> dict:
        """Admin resets a user's password.

        Si 'password' viene informado, se usa esa (ej. DNI del usuario).
        Si no, se genera una temporal aleatoria.
        """
        user = await self.user_service.get_user_by_id(user_id)

        if user is None:
            raise HTTPException(status_code=404, detail="Usuario no encontrado")

        if password:
            final_password = password
            force_change = False
        else:
            final_password = generate_temp_password()
            force_change = True

        # bcrypt — secure password hashing
        new_hash = hash_password_bcrypt(final_password)

        await self.user_service.update_user_field(user_id, "password", new_hash)
        # Clear salt field since bcrypt stores it in the hash
        await self.user_service.update_user_field(user_id, "salt", "")

        # Solo forzar cambio si la contraseña la generó el sistema
        await self.user_service.update_user_field(
            user_id, "requiere_cambio_password", "TRUE" if force_change else "FALSE"
        )

        return {
            "message": f"Contraseña reseteada para {user.usuario}",
            "temp_password": final_password if force_change else None,
        }
    
    async def refresh_token(self, token: str) -> dict:
        """Refresh a JWT token."""
        payload = decode_access_token(token)
        
        if payload is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token inválido o expirado"
            )
        
        user_id = payload.get("sub")
        user = await self.user_service.get_user_by_id(int(user_id))
        
        if user is None or not user.activo:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Usuario no válido"
            )
        
        roles_efectivos = ([r for r in user.roles if r not in (6, 7, 8)]
                           or [r for r in user.roles if r not in (7, 8)])
        rol_principal = max(roles_efectivos) if roles_efectivos else (6 if 7 in user.roles else 0)
        
        new_token_data = {
            "sub": str(user.id),
            "usuario": user.usuario,
            "rol_principal": rol_principal,
            "roles": user.roles,
            "areas": user.areas,
        }
        
        new_token = create_access_token(new_token_data)
        
        return {"token": new_token}