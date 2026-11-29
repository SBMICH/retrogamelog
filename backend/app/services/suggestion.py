"""Sugerencia de qué jugar (H10): elige al azar del backlog del usuario. Solo lee."""

from random import Random

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Game, GameStatus, UserGame

# Peso de cada prioridad (1 alta, 2 media, 3 baja). Sin prioridad pesa 1, como la baja.
_WEIGHTS = {1: 3, 2: 2, 3: 1}
_NO_PRIORITY_WEIGHT = 1


def weight(priority: int | None) -> int:
    return _WEIGHTS.get(priority, _NO_PRIORITY_WEIGHT)


def pick_backlog_game(db: Session, user_id: int, platform_id: int | None, rng: Random) -> int | None:
    """ID del registro elegido, o `None` si no hay candidatos.

    Los candidatos van ordenados por ID y la elección usa un solo número de `rng.random()`, así que
    un test que fije ese número sabe exactamente qué juego sale en cada tramo.
    """
    statement = (
        select(UserGame.id, UserGame.priority)
        .join(Game, Game.id == UserGame.game_id)
        .where(UserGame.user_id == user_id, UserGame.status == GameStatus.backlog)
        .order_by(UserGame.id)
    )
    if platform_id is not None:
        statement = statement.where(Game.platform_id == platform_id)
    candidates = [(user_game_id, weight(priority)) for user_game_id, priority in db.execute(statement)]
    if not candidates:
        return None
    target = rng.random() * sum(w for _, w in candidates)
    accumulated = 0
    for user_game_id, w in candidates:
        accumulated += w
        if target < accumulated:
            return user_game_id
    return candidates[-1][0]  # por redondeo, si el número cae justo en el extremo
