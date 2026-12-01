import os
from dataclasses import dataclass, field

# Orígenes del frontend en desarrollo local (servidor de Vite).
DEFAULT_CORS_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]

# HS256 necesita una clave de al menos 256 bits (RFC 7518, sección 3.2).
MIN_JWT_SECRET_LENGTH = 32
DEFAULT_ACCESS_TOKEN_EXPIRE_MINUTES = 60
# Sin token de refresco, un token robado vale hasta que caduca: no más de una semana.
MAX_ACCESS_TOKEN_EXPIRE_MINUTES = 7 * 24 * 60
# Tras estos fallos con un mismo correo, no se admiten más intentos durante el bloqueo.
MAX_FAILED_LOGINS = 5
LOGIN_LOCK_MINUTES = 15
# Intentos de inicio de sesión (correctos o no) que puede hacer una misma IP por ventana.
MAX_LOGINS_PER_IP = 20
IP_WINDOW_MINUTES = 15
# Filas caducadas que cada intento de inicio de sesión borra, como mucho, de cada tabla de intentos.
LOGIN_CLEANUP_BATCH = 100
# Tamaño máximo del cuerpo de una petición: 64 KiB. Una nota de 5000 caracteres cabe de sobra,
# incluso escrita como pares de escapes unicode de caracteres de 4 bytes (12 bytes cada uno).
MAX_BODY_BYTES = 64 * 1024
# Descargas de detalles (POST /games/{id}/details) que un usuario puede provocar por ventana.
MAX_DETAILS_REQUESTS = 20
DETAILS_WINDOW_MINUTES = 60
# Cuánto espera una petición a que otra termine de descargar los detalles del mismo juego.
DETAILS_LOCK_TIMEOUT_SECONDS = 10


# Hashes de contraseña (argon2id, 64 MiB cada uno) que pueden calcularse a la vez. Un servidor de
# 512 MB (Render gratis) no aguanta decenas de hilos con 64 MiB cada uno.
MAX_CONCURRENT_HASHES = 2

# Esquemas con los que los proveedores (Render, Heroku) entregan la URL de PostgreSQL. SQLAlchemy
# los interpretaría como psycopg2, que no está instalado: se cambian por el de psycopg 3.
_POSTGRES_SCHEMES = ("postgresql://", "postgres://")
_PSYCOPG_SCHEME = "postgresql+psycopg://"


def normalize_database_url(url: str) -> str:
    """Cambia solo el esquema `postgresql://` o `postgres://` por `postgresql+psycopg://`.

    Se quitan los espacios de los extremos (un pegado con espacio o salto de línea) y el esquema
    se reconoce sin distinguir mayúsculas. El resto de la URL (usuario, clave, parámetros como
    `?sslmode=require`) no se toca.
    """
    url = url.strip()
    for scheme in _POSTGRES_SCHEMES:
        if url[: len(scheme)].lower() == scheme:
            return _PSYCOPG_SCHEME + url[len(scheme) :]
    return url


@dataclass(frozen=True)
class Settings:
    # repr=False: la URL lleva la clave de la base y no debe salir en ningún registro.
    database_url: str = field(repr=False)


def get_settings() -> Settings:
    """Lee la configuración de las variables de entorno. No hay valores por defecto con credenciales."""
    try:
        return Settings(database_url=normalize_database_url(os.environ["DATABASE_URL"]))
    except KeyError:
        raise RuntimeError("Falta la variable de entorno DATABASE_URL.") from None


@dataclass(frozen=True)
class AuthSettings:
    # repr=False: el secreto no aparece si alguien imprime o registra la configuración.
    jwt_secret: str = field(repr=False)
    access_token_expire_minutes: int


def get_auth_settings() -> AuthSettings:
    """Configuración de los tokens. JWT_SECRET no tiene valor por defecto: sin él, la API no arranca."""
    secret = os.environ.get("JWT_SECRET")
    if secret is None:
        raise RuntimeError("Falta la variable de entorno JWT_SECRET.")
    if len(secret.strip()) < MIN_JWT_SECRET_LENGTH:
        raise RuntimeError(
            f"JWT_SECRET es demasiado corto: necesita al menos {MIN_JWT_SECRET_LENGTH} caracteres."
        )

    raw = os.environ.get("ACCESS_TOKEN_EXPIRE_MINUTES", str(DEFAULT_ACCESS_TOKEN_EXPIRE_MINUTES))
    try:
        minutes = int(raw)
    except ValueError:
        minutes = 0
    if not 1 <= minutes <= MAX_ACCESS_TOKEN_EXPIRE_MINUTES:
        raise RuntimeError(
            f"ACCESS_TOKEN_EXPIRE_MINUTES debe ser un entero entre 1 y {MAX_ACCESS_TOKEN_EXPIRE_MINUTES}."
        )
    return AuthSettings(jwt_secret=secret, access_token_expire_minutes=minutes)


def get_cors_origins() -> list[str]:
    """Orígenes desde los que el navegador puede llamar a la API (CORS).

    Se leen de CORS_ORIGINS, separados por comas. Sin la variable se usan los de desarrollo local.
    Nunca se admite "*": hay que nombrar cada origen.
    """
    raw = os.environ.get("CORS_ORIGINS")
    if raw is None:
        return list(DEFAULT_CORS_ORIGINS)

    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    for origin in origins:
        if origin == "*":
            raise RuntimeError("CORS_ORIGINS no admite '*': indica los orígenes uno por uno.")
        if not origin.startswith(("http://", "https://")):
            raise RuntimeError(
                f"CORS_ORIGINS contiene un origen inválido: {origin!r} (debe empezar por http:// o https://)."
            )
    return origins
