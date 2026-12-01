from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app.api.errors import validation_error_handler
from app.api.router import api_router
from app.core.body_limit import BodyLimitMiddleware
from app.core.config import MAX_BODY_BYTES, get_auth_settings, get_cors_origins


def create_app() -> FastAPI:
    # Se comprueba al arrancar: sin un JWT_SECRET válido, la API no se levanta.
    auth_settings = get_auth_settings()

    app = FastAPI(
        title="RetroGameLog API",
        description="Diario y catálogo de videojuegos retro.",
        version="0.1.0",
    )
    app.state.auth_settings = auth_settings
    app.add_exception_handler(RequestValidationError, validation_error_handler)

    # El límite del cuerpo se añade ANTES que CORS: el último middleware añadido queda por fuera,
    # así el 413 pasa por CORS y lleva sus cabeceras.
    app.add_middleware(BodyLimitMiddleware, max_bytes=MAX_BODY_BYTES)

    # La autenticación irá por token en la cabecera Authorization, no por cookies,
    # así que no se permiten credenciales entre orígenes.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_cors_origins(),
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        # Sin esto el navegador no deja leer Retry-After del 429 del bloqueo por intentos fallidos.
        expose_headers=["Retry-After"],
    )

    @app.get("/health", tags=["sistema"])
    async def health() -> dict[str, str]:
        """Indica que la API está viva. Lo usará Render para comprobar el servicio.

        Es `async` a propósito: corre en el bucle de eventos y no en el grupo de 40 hilos, que
        puede estar ocupado esperando turno para un hash (ver `app/core/security.py`).
        """
        return {"status": "ok"}

    app.include_router(api_router)

    return app


app = create_app()
