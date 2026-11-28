"""Mi historial cronológico (H6). Todo se filtra por el usuario autenticado: lo ajeno es 404.

Editar o borrar entradas nunca cambia el estado actual del juego.
"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Query, Response, status
from sqlalchemy import Select, delete, select

from app.api.deps import CurrentUser, DbSession
from app.api.pagination import Page, Pagination, build_page, paginate
from app.models import Game, LogEntry, LogKind, Platform, UserGame
from app.schemas.user_games import (
    INT32_MAX,
    LogEntryCreate,
    LogEntryItem,
    LogEntryUpdate,
    game_ref,
)
from app.services import user_games as service

router = APIRouter(
    prefix="/me",
    tags=["mi historial"],
    responses={
        401: {"description": "Falta el token o no es válido"},
        404: {"description": "No existe o no es tuyo"},
    },
)

Id = Annotated[int, Path(ge=1, le=INT32_MAX)]


def _base_select(user_id: int) -> Select:
    return (
        select(LogEntry, Game, Platform)
        .join(UserGame, UserGame.id == LogEntry.user_game_id)
        .join(Game, Game.id == UserGame.game_id)
        .join(Platform, Platform.id == Game.platform_id)
        .where(UserGame.user_id == user_id)
    )


def _item(entry: LogEntry, game: Game, platform: Platform) -> dict:
    return {
        "id": entry.id,
        "user_game_id": entry.user_game_id,
        "kind": entry.kind,
        "entry_date": entry.entry_date,
        "note": entry.note,
        "created_at": entry.created_at,
        "game": game_ref(game, platform),
    }


def _read_item(db, user_id: int, entry_id: int) -> dict:
    row = db.execute(_base_select(user_id).where(LogEntry.id == entry_id)).one()
    return _item(*row)


@router.get("/log", response_model=Page[LogEntryItem])
def list_my_log(
    user: CurrentUser,
    db: DbSession,
    pagination: Pagination,
    from_date: Annotated[date | None, Query(alias="from")] = None,
    to_date: Annotated[date | None, Query(alias="to")] = None,
    kind: LogKind | None = None,
) -> dict:
    statement = _base_select(user.id)
    if from_date is not None:
        statement = statement.where(LogEntry.entry_date >= from_date)
    if to_date is not None:
        statement = statement.where(LogEntry.entry_date <= to_date)
    if kind is not None:
        statement = statement.where(LogEntry.kind == kind)
    # Lo más reciente primero; a igual fecha, la entrada creada después va antes.
    statement = statement.order_by(LogEntry.entry_date.desc(), LogEntry.id.desc())
    rows, total = paginate(db, statement, pagination)
    return build_page([_item(*row) for row in rows], total, pagination)


@router.post(
    "/games/{user_game_id}/log",
    response_model=LogEntryItem,
    status_code=status.HTTP_201_CREATED,
)
def add_log_entry(user_game_id: Id, body: LogEntryCreate, user: CurrentUser, db: DbSession) -> dict:
    # El bloqueo compartido impide que el juego se borre mientras se inserta la entrada.
    user_game = service.lock_user_game_shared(db, user.id, user_game_id)
    if user_game is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No está en tu registro.")
    entry = LogEntry(
        user_game_id=user_game.id,
        kind=body.kind,
        entry_date=body.entry_date or service.utc_today(),
        note=body.note,
    )
    db.add(entry)
    service.flush_or_fail(db)
    # La respuesta se arma antes del commit, con el juego bloqueado: no depende de que siga existiendo.
    item = LogEntryItem.model_validate(_read_item(db, user.id, entry.id))
    db.commit()
    return item


@router.patch("/log/{entry_id}", response_model=LogEntryItem)
def update_log_entry(entry_id: Id, body: LogEntryUpdate, user: CurrentUser, db: DbSession) -> dict:
    entry = db.scalar(
        select(LogEntry)
        .join(UserGame, UserGame.id == LogEntry.user_game_id)
        .where(LogEntry.id == entry_id, UserGame.user_id == user.id)
        .with_for_update(of=LogEntry)
    )
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No existe esa entrada.")
    for field in body.model_fields_set:
        setattr(entry, field, getattr(body, field))
    service.flush_or_fail(db)
    item = LogEntryItem.model_validate(_read_item(db, user.id, entry_id))
    db.commit()
    return item


@router.delete("/log/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_log_entry(entry_id: Id, user: CurrentUser, db: DbSession) -> Response:
    owned = select(UserGame.id).where(UserGame.user_id == user.id)
    result = db.execute(
        delete(LogEntry).where(LogEntry.id == entry_id, LogEntry.user_game_id.in_(owned))
    )
    if result.rowcount == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No existe esa entrada.")
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
