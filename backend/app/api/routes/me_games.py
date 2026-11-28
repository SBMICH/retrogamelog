"""Mi registro de juegos (H4, H5, H7). Todo se filtra por el usuario autenticado: lo ajeno es 404."""

from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path, Query, Response, status
from sqlalchemy import Select, delete, select

from app.api.deps import CurrentUser, DbSession
from app.api.pagination import Page, Pagination, build_page, paginate
from app.models import Game, GameStatus, LogEntry, PlaySetup, Platform, UserGame
from app.schemas.user_games import (
    INT32_MAX,
    UserGameCreate,
    UserGameDetail,
    UserGameItem,
    UserGameUpdate,
    game_ref,
)
from app.services import user_games as service

router = APIRouter(
    prefix="/me/games",
    tags=["mi registro"],
    responses={401: {"description": "Falta el token o no es válido"}},
)

UserGameId = Annotated[int, Path(ge=1, le=INT32_MAX)]
NOT_FOUND = "No está en tu registro."

SortName = Literal["updated", "title", "rating", "priority"]


def _order_by(sort: SortName) -> list:
    """Orden de cada `sort`. Los vacíos van al final y el ID desempata, para que las páginas no
    repitan ni se salten juegos."""
    if sort == "title":
        return [Game.title.asc(), UserGame.id.asc()]
    if sort == "rating":
        return [UserGame.rating.desc().nulls_last(), UserGame.id.asc()]
    if sort == "priority":
        return [UserGame.priority.asc().nulls_last(), UserGame.id.asc()]
    return [UserGame.updated_at.desc(), UserGame.id.desc()]


def _base_select(user_id: int) -> Select:
    return (
        select(UserGame, Game, Platform)
        .join(Game, Game.id == UserGame.game_id)
        .join(Platform, Platform.id == Game.platform_id)
        .where(UserGame.user_id == user_id)
    )


def _item(user_game: UserGame, game: Game, platform: Platform) -> dict:
    return {
        "id": user_game.id,
        "game": game_ref(game, platform),
        "status": user_game.status,
        "rating": user_game.rating,
        "priority": user_game.priority,
        "has_notes": bool(user_game.notes),
        "created_at": user_game.created_at,
        "updated_at": user_game.updated_at,
    }


def read_detail(db, user_id: int, user_game_id: int) -> dict | None:
    """Detalle con historial y configuraciones, o `None` si no existe o es de otro usuario."""
    row = db.execute(_base_select(user_id).where(UserGame.id == user_game_id)).first()
    if row is None:
        return None
    user_game, game, platform = row
    log = db.scalars(
        select(LogEntry)
        .where(LogEntry.user_game_id == user_game.id)
        .order_by(LogEntry.entry_date.desc(), LogEntry.id.desc())
    ).all()
    setups = db.scalars(
        select(PlaySetup).where(PlaySetup.user_game_id == user_game.id).order_by(PlaySetup.id)
    ).all()
    return {
        **_item(user_game, game, platform),
        "notes": user_game.notes,
        "log": log,
        "setups": setups,
    }


@router.get("", response_model=Page[UserGameItem])
def list_my_games(
    user: CurrentUser,
    db: DbSession,
    pagination: Pagination,
    status_filter: Annotated[GameStatus | None, Query(alias="status")] = None,
    platform_id: Annotated[int | None, Query(ge=1, le=INT32_MAX)] = None,
    sort: SortName = "updated",
) -> dict:
    statement = _base_select(user.id)
    if status_filter is not None:
        statement = statement.where(UserGame.status == status_filter)
    if platform_id is not None:
        statement = statement.where(Game.platform_id == platform_id)
    rows, total = paginate(db, statement.order_by(*_order_by(sort)), pagination)
    return build_page([_item(*row) for row in rows], total, pagination)


@router.post(
    "",
    response_model=UserGameDetail,
    status_code=status.HTTP_201_CREATED,
    responses={
        404: {"description": "El juego no existe"},
        409: {"description": "El juego ya está en tu registro"},
    },
)
def add_my_game(body: UserGameCreate, user: CurrentUser, db: DbSession) -> UserGameDetail:
    try:
        user_game = service.add_game(
            db,
            user.id,
            body.game_id,
            body.status,
            body.status_date,
            body.rating,
            body.notes,
            body.priority,
        )
    except service.GameNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "El juego no existe.") from None
    except service.AlreadyInLog:
        raise HTTPException(status.HTTP_409_CONFLICT, "El juego ya está en tu registro.") from None
    # La respuesta se arma antes del commit: así no depende de que el juego siga existiendo después.
    detail = UserGameDetail.model_validate(read_detail(db, user.id, user_game.id))
    db.commit()
    return detail


@router.get(
    "/{user_game_id}",
    response_model=UserGameDetail,
    responses={404: {"description": "No está en tu registro"}},
)
def read_my_game(user_game_id: UserGameId, user: CurrentUser, db: DbSession) -> dict:
    detail = read_detail(db, user.id, user_game_id)
    if detail is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    return detail


@router.patch(
    "/{user_game_id}",
    response_model=UserGameDetail,
    responses={404: {"description": "No está en tu registro"}},
)
def update_my_game(
    user_game_id: UserGameId, body: UserGameUpdate, user: CurrentUser, db: DbSession
) -> UserGameDetail:
    user_game = service.lock_user_game(db, user.id, user_game_id)
    if user_game is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    changes = {
        field: getattr(body, field) for field in body.model_fields_set if field != "status_date"
    }
    service.apply_changes(db, user_game, changes, body.status_date)
    # Con la fila bloqueada y antes del commit: ningún borrado puede colarse entre ambos.
    detail = UserGameDetail.model_validate(read_detail(db, user.id, user_game_id))
    db.commit()
    return detail


@router.delete(
    "/{user_game_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"description": "No está en tu registro"}},
)
def delete_my_game(user_game_id: UserGameId, user: CurrentUser, db: DbSession) -> Response:
    # El historial y las configuraciones se borran en cascada, en la base de datos.
    result = db.execute(
        delete(UserGame).where(UserGame.id == user_game_id, UserGame.user_id == user.id)
    )
    if result.rowcount == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
