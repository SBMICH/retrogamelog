from fastapi import APIRouter

from app.api.routes import auth, catalog, games, me

# Todas las rutas de la API cuelgan de /api/v1 (ver docs/endpoints.md).
api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(me.router)
api_router.include_router(catalog.router)
api_router.include_router(games.router)
