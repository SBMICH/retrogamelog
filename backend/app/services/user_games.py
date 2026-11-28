"""Reglas del registro personal (H4, H5, H6, H7): transiciones de estado, fechas y escritura.

Las rutas de `app/api/routes/me_games.py` y `me_log.py` solo traducen HTTP; aquí vive la lógica.
"""

from datetime import date, datetime, timedelta, timezone

import psycopg.errors
from sqlalchemy import select
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.orm import Session

from app.models import Game, GameStatus, LogEntry, LogKind, UserGame

# Longitud máxima de la nota de un juego y de cada entrada del historial. Se comprueba solo en la
# API (en la base las columnas son `text`, sin límite).
MAX_NOTE_LENGTH = 5000

# Tabla de transiciones de docs/diseno-bd.md: (estado anterior, estado nuevo) -> entrada creada.
# La clave `None` como estado anterior es "juego nuevo". Son 16 filas; la 17.ª (cualquier estado
# hacia sí mismo, sin entrada) la resuelve `transition_kind`.
_TRANSITIONS: dict[tuple[GameStatus | None, GameStatus], LogKind | None] = {
    (None, GameStatus.backlog): None,
    (None, GameStatus.playing): LogKind.started,
    (None, GameStatus.completed): LogKind.completed,
    (None, GameStatus.dropped): LogKind.dropped,
    (GameStatus.backlog, GameStatus.playing): LogKind.started,
    (GameStatus.backlog, GameStatus.completed): LogKind.completed,
    (GameStatus.backlog, GameStatus.dropped): LogKind.dropped,
    (GameStatus.playing, GameStatus.completed): LogKind.completed,
    (GameStatus.playing, GameStatus.dropped): LogKind.dropped,
    (GameStatus.playing, GameStatus.backlog): None,
    (GameStatus.completed, GameStatus.playing): LogKind.replayed,
    (GameStatus.completed, GameStatus.dropped): LogKind.dropped,
    (GameStatus.completed, GameStatus.backlog): None,
    (GameStatus.dropped, GameStatus.playing): LogKind.started,
    (GameStatus.dropped, GameStatus.completed): LogKind.completed,
    (GameStatus.dropped, GameStatus.backlog): None,
}


def transition_kind(old: GameStatus | None, new: GameStatus) -> LogKind | None:
    """Entrada de historial que crea pasar de `old` a `new` (`None` = no crea ninguna)."""
    if old == new:
        return None
    return _TRANSITIONS[(old, new)]


def utc_today() -> date:
    return datetime.now(timezone.utc).date()


def latest_allowed_date() -> date:
    """Última fecha aceptada: mañana (UTC). Deja margen para quien está en una zona horaria por
    delante del servidor; más allá de eso la fecha es "más de un día en el futuro"."""
    return utc_today() + timedelta(days=1)


class GameNotFound(Exception):
    """El juego del catálogo no existe."""


class AlreadyInLog(Exception):
    """El usuario ya tiene ese juego en su registro."""


class StorageError(Exception):
    """La base rechazó la escritura.

    Se lanza sin el error original. Los parámetros de la sentencia ya van ocultos (el motor usa
    `hide_parameters=True`), pero el mensaje de PostgreSQL de una violación de restricción incluye
    la fila rechazada (`DETAIL: Failing row contains (...)`), con la nota privada dentro, y psycopg
    lo copia al texto de la excepción. El cliente recibe un 500 genérico.
    """


def flush_or_fail(db: Session) -> None:
    """`flush` que convierte cualquier error de la base en `StorageError`, sin datos del usuario."""
    try:
        db.flush()
    except DBAPIError:
        db.rollback()
        raise StorageError("No se pudo guardar el cambio.") from None


def add_game(
    db: Session,
    user_id: int,
    game_id: int,
    status: GameStatus,
    status_date: date | None,
    rating: int | None,
    notes: str | None,
    priority: int | None,
) -> UserGame:
    """Agrega el juego al registro y crea la entrada de historial que corresponda. No hace commit.

    La unicidad la garantiza la restricción `(user_id, game_id)` de la base, no una consulta previa:
    dos peticiones simultáneas no pueden duplicar el juego.
    """
    if db.get(Game, game_id) is None:
        raise GameNotFound
    user_game = UserGame(
        user_id=user_id,
        game_id=game_id,
        status=status,
        rating=rating,
        notes=notes,
        priority=priority,
    )
    db.add(user_game)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        if isinstance(exc.orig, psycopg.errors.UniqueViolation):
            raise AlreadyInLog from None
        raise StorageError("No se pudo guardar el cambio.") from None
    _record_transition(db, user_game, None, status, status_date)
    flush_or_fail(db)
    return user_game


def lock_user_game(db: Session, user_id: int, user_game_id: int) -> UserGame | None:
    """El juego del registro del usuario, con la fila bloqueada hasta el final de la transacción.

    Quien cambie el estado a la vez espera aquí y ve el estado ya cambiado, así que cada transición
    crea su entrada exactamente una vez. Devuelve `None` si no existe o es de otro usuario.
    """
    return db.scalar(
        select(UserGame)
        .where(UserGame.id == user_game_id, UserGame.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def lock_user_game_shared(db: Session, user_id: int, user_game_id: int) -> UserGame | None:
    """Como `lock_user_game`, pero con un bloqueo que no impide otras altas de historial.

    Sirve para insertar una entrada: impide que el juego se borre justo en medio.
    """
    return db.scalar(
        select(UserGame)
        .where(UserGame.id == user_game_id, UserGame.user_id == user_id)
        .with_for_update(read=True, key_share=True)
        .execution_options(populate_existing=True)
    )


def apply_changes(
    db: Session, user_game: UserGame, changes: dict, status_date: date | None
) -> None:
    """Aplica solo los campos enviados (`changes`) y, si cambia el estado, crea su entrada.

    `user_game` debe venir de `lock_user_game`. No hace commit.
    """
    old_status = user_game.status
    for field, value in changes.items():
        setattr(user_game, field, value)
    new_status = changes.get("status", old_status)
    _record_transition(db, user_game, old_status, new_status, status_date)
    flush_or_fail(db)


def _record_transition(
    db: Session,
    user_game: UserGame,
    old: GameStatus | None,
    new: GameStatus,
    status_date: date | None,
) -> None:
    kind = transition_kind(old, new)
    if kind is not None:
        db.add(
            LogEntry(
                user_game_id=user_game.id,
                kind=kind,
                entry_date=status_date or utc_today(),
            )
        )
