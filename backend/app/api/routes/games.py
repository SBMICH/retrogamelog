"""Búsqueda y ficha de juegos (H2, H3). Los GET son públicos y nunca escriben ni llaman a APIs externas."""

from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy import Select, and_, exists, func, select

from app.api.deps import CurrentUser, DbSession
from app.api.pagination import Page, Pagination, build_page, paginate
from app.models import Game, GameGenre, Genre, Platform
from app.schemas.catalog import GameListItem, GameOut
from app.services.game_details import ensure_details
from app.services.ra_game import MAX_YEAR, MIN_YEAR, GameDetailsClient

router = APIRouter(
    prefix="/games",
    tags=["juegos"],
    responses={404: {"description": "El juego no existe"}},
)

INT32_MAX = 2_147_483_647
GameId = Annotated[int, Path(ge=1, le=INT32_MAX)]


def get_details_client_factory() -> Callable[[str], GameDetailsClient]:
    """Cómo se crea el cliente de RetroAchievements. Los tests lo sustituyen por uno simulado."""
    return GameDetailsClient


ClientFactory = Annotated[Callable[[str], GameDetailsClient], Depends(get_details_client_factory)]


def escape_like(expression):
    """% y _ son texto normal en la búsqueda, no comodines. La barra invertida es el escape.

    Se aplica a la expresión YA normalizada: unaccent convierte ％, ＿ y ＼ (anchura completa) en
    %, _ y \\, y si se escapara antes de normalizar actuarían como comodines.
    """
    escaped = func.replace(expression, "\\", "\\\\")
    escaped = func.replace(escaped, "%", "\\%")
    return func.replace(escaped, "_", "\\_")


def normalized(expression):
    """Minúsculas y sin acentos: la misma expresión que indexa la migración 0003."""
    return func.rgl_unaccent(func.lower(expression))


def build_search_statement(
    q: str | None, platform_id: int | None, genre_id: int | None, year: int | None
) -> Select:
    statement = select(
        Game.id,
        Game.title,
        Game.release_year,
        Game.icon_url,
        Platform.id.label("platform_id"),
        Platform.name.label("platform_name"),
        Platform.short_name.label("platform_short_name"),
    ).join(Platform, Platform.id == Game.platform_id)

    text = q.strip() if q else ""
    if text:
        pattern = "%" + escape_like(normalized(text)) + "%"
        statement = statement.where(normalized(Game.title).like(pattern, escape="\\"))
    if platform_id is not None:
        statement = statement.where(Game.platform_id == platform_id)
    if genre_id is not None:
        statement = statement.where(
            exists().where(and_(GameGenre.game_id == Game.id, GameGenre.genre_id == genre_id))
        )
    if year is not None:
        statement = statement.where(Game.release_year == year)

    # El id desempata títulos iguales: así el orden y las páginas son estables.
    return statement.order_by(Game.title, Game.id)


@router.get("", response_model=Page[GameListItem])
def search_games(
    db: DbSession,
    params: Pagination,
    q: Annotated[
        str | None,
        # Sin caracteres de control (como %00): PostgreSQL no los admite en un texto y daría 500.
        Query(
            max_length=100,
            pattern=r"^[^\x00-\x1f\x7f-\x9f]*$",
            description="Parte del título",
        ),
    ] = None,
    platform_id: Annotated[int | None, Query(ge=1, le=INT32_MAX)] = None,
    genre_id: Annotated[int | None, Query(ge=1, le=INT32_MAX)] = None,
    # El mismo rango que se acepta al guardar el año de los detalles.
    year: Annotated[int | None, Query(ge=MIN_YEAR, le=MAX_YEAR)] = None,
) -> dict:
    statement = build_search_statement(q, platform_id, genre_id, year)
    rows, total = paginate(db, statement, params)
    items = [
        {
            "id": row.id,
            "title": row.title,
            "platform": {
                "id": row.platform_id,
                "name": row.platform_name,
                "short_name": row.platform_short_name,
            },
            "release_year": row.release_year,
            "icon_url": row.icon_url,
        }
        for row in rows
    ]
    return build_page(items, total, params)


def read_game(db: DbSession, game_id: int) -> dict:
    row = db.execute(
        select(Game, Platform).join(Platform, Platform.id == Game.platform_id).where(Game.id == game_id)
    ).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="El juego no existe.")
    game, platform = row
    genres = db.scalars(
        select(Genre)
        .join(GameGenre, GameGenre.genre_id == Genre.id)
        .where(GameGenre.game_id == game_id)
        .order_by(Genre.name, Genre.id)
    ).all()
    return {
        "id": game.id,
        "title": game.title,
        "platform": platform,
        "release_year": game.release_year,
        "developer": game.developer,
        "genres": genres,
        "icon_url": game.icon_url,
        "cover_url": game.cover_url,
        "has_details": game.details_fetched_at is not None,
        "details_fetched_at": game.details_fetched_at,
    }


@router.get("/{game_id}", response_model=GameOut)
def get_game(game_id: GameId, db: DbSession) -> dict:
    return read_game(db, game_id)


@router.post(
    "/{game_id}/details",
    response_model=GameOut,
    responses={
        401: {"description": "Falta el token o no es válido"},
        409: {"description": "Otra petición está descargando este juego; reintentar en unos segundos"},
        429: {"description": "Demasiadas descargas de detalles (cabecera Retry-After)"},
        502: {"description": "RetroAchievements no respondió bien"},
        503: {"description": "El servidor no tiene configurada la clave de RetroAchievements"},
    },
)
def fetch_game_details(
    game_id: GameId, user: CurrentUser, db: DbSession, client_factory: ClientFactory
) -> dict:
    ensure_details(db, game_id, user.id, client_factory)
    # Sin bloqueos ni objetos caducados: se lee la ficha tal como quedó en la base.
    db.rollback()
    db.expire_all()
    return read_game(db, game_id)
