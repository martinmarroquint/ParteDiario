import os
from pydantic_settings import BaseSettings
from pydantic import field_validator


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""
    
    # Google Sheets
    GOOGLE_SHEETS_API_KEY: str = ""
    GOOGLE_SHEETS_ID: str = ""
    GOOGLE_APPS_SCRIPT_URL: str = ""  # Apps Script web app URL for write operations
    
    # Apps Script HMAC signing — prevents unauthorized direct calls
    APPSCRIPT_HMAC_SECRET: str = ""
    
    # Admin access key — validated server-side, NOT in frontend
    CLAVE_SECRETA: str = ""
    
    # Mesa de Partes (separate sheet)
    MESA_PARTES_SHEET_ID: str = ""
    MESA_PARTES_APPS_SCRIPT_URL: str = ""
    
    # JWT
    JWT_SECRET: str = ""
    JWT_ALGORITHM: str = "HS256"

    # Clave del sello de firmas de solicitudes (si falta se usa JWT_SECRET).
    # Debe ser ESTABLE: si cambia, las firmas anteriores no se pueden verificar.
    FIRMA_SECRET: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480  # 8 hours
    
    # CORS
    ALLOWED_ORIGINS: str = "http://localhost:5173,http://localhost:3000,https://rolesdeservicio.web.app"
    
    # Rate Limiting
    RATE_LIMIT_LOGIN: str = "10/minute"
    RATE_LIMIT_API: str = "100/minute"
    
    # Environment
    ENVIRONMENT: str = "development"
    LOG_LEVEL: str = "INFO"
    
    # Supabase (PostgreSQL)
    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_KEY: str = ""  # service_role key (server-side only)
    USE_SUPABASE: bool = False  # Toggle: True = Supabase, False = Google Sheets (legacy)

    # App Info
    APP_NAME: str = "OCR Roles Servicio API"
    APP_VERSION: str = "2.0.0"
    
    @field_validator("JWT_SECRET")
    @classmethod
    def validate_jwt_secret(cls, v):
        if not v:
            raise ValueError(
                "JWT_SECRET es obligatorio. Configure la variable de entorno JWT_SECRET "
                "con un string aleatorio de al menos 32 caracteres. "
                "Ejemplo: python -c \"import secrets; print(secrets.token_hex(32))\""
            )
        if len(v) < 16:
            raise ValueError(
                f"JWT_SECRET debe tener al menos 16 caracteres (actual: {len(v)}). "
                "Use: python -c \"import secrets; print(secrets.token_hex(32))\""
            )
        return v
    
    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"


settings = Settings()
