"""Estadísticas personales y sugerencia de qué jugar (H9, H10). Solo lectura, del usuario autenticado."""

from random import Random, SystemRandom
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.api.deps import CurrentUser, DbSession
from app.api.routes.me_games import _base_select, _item
from app.models import UserGame
from app.schemas.stats import Stats
from app.schemas.user_games import INT32_MAX, UserGameItem
from app.services import stats as stats_service
from app.services import suggestion as suggestion_service

router = APIRouter(
    prefix="/me",
    tags=["estadísticas"],
    responses={401: {"description": "Falta el token o no es válido"}},
)

_system_random = SystemRandom()


def get_random() -> Random:
    """Fuente de azar de la sugerencia. Los tests la sustituyen con `app.dependency_overrides`."""
    return _system_random


@router.get("/stats", response_model=Stats)
def my_stats(user: CurrentUser, db: DbSession) -> dict:
    return stats_service.read_stats(db, user.id)


@router.get(
    "/suggestion",
    response_model=UserGameItem,
    responses={404: {"description": "No hay juegos en el backlog (con ese filtro)"}},
)
def my_suggestion(
    user: CurrentUser,
    db: DbSession,
    rng: Annotated[Random, Depends(get_random)],
    platform_id: Annotated[int | None, Query(ge=1, le=INT32_MAX)] = None,
) -> dict:
    user_game_id = suggestion_service.pick_backlog_game(db, user.id, platform_id, rng)
    # Si otra petición borra el juego entre la elección y esta consulta, no hay fila: mismo 404.
    row = (
        None
        if user_game_id is None
        else db.execute(_base_select(user.id).where(UserGame.id == user_game_id)).first()
    )
    if row is None:
        detail = (
            "No tienes juegos en el backlog."
            if platform_id is None
            else "No tienes juegos en el backlog de esa consola."
        )
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail)
    return _item(*row)
