"""Estadísticas personales (H9). Solo lee: nunca escribe. Todo se filtra por el usuario."""

from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import extract, func, select
from sqlalchemy.orm import Session

from app.models import Game, GameStatus, LogEntry, LogKind, Platform, UserGame
from app.schemas.user_games import game_ref as _game_ref


def _round_one_decimal(value: Decimal) -> float:
    # Mitad hacia arriba (7.25 -> 7.3); el round() de Python redondea al par.
    return float(Decimal(value).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def _by_status(db: Session, user_id: int) -> dict[str, int]:
    counts = {s.value: 0 for s in GameStatus}
    rows = db.execute(
        select(UserGame.status, func.count()).where(UserGame.user_id == user_id).group_by(
            UserGame.status
        )
    )
    for status, count in rows:
        counts[status.value] = count
    return counts


def _by_platform(db: Session, user_id: int) -> list[dict]:
    count = func.count(UserGame.id)
    rows = db.execute(
        select(Platform, count)
        .select_from(UserGame)
        .join(Game, Game.id == UserGame.game_id)
        .join(Platform, Platform.id == Game.platform_id)
        .where(UserGame.user_id == user_id)
        .group_by(Platform.id)
        .order_by(count.desc(), Platform.name.asc(), Platform.id.asc())
    )
    return [{"platform": platform, "count": n} for platform, n in rows]


def _rating(db: Session, user_id: int) -> tuple[float | None, int]:
    average, rated = db.execute(
        select(func.avg(UserGame.rating), func.count(UserGame.rating)).where(
            UserGame.user_id == user_id
        )
    ).one()
    return (None if average is None else _round_one_decimal(average)), rated


def _completed_by_year(db: Session, user_id: int) -> list[dict]:
    year = extract("year", LogEntry.entry_date).label("year")
    times = func.count(LogEntry.id).label("times")
    rows = db.execute(
        select(year, UserGame.id, Game, Platform, times)
        .select_from(LogEntry)
        .join(UserGame, UserGame.id == LogEntry.user_game_id)
        .join(Game, Game.id == UserGame.game_id)
        .join(Platform, Platform.id == Game.platform_id)
        .where(UserGame.user_id == user_id, LogEntry.kind == LogKind.completed)
        .group_by(year, UserGame.id, Game.id, Platform.id)
        .order_by(year.desc(), Game.title.asc(), UserGame.id.asc())
    )
    years: dict[int, dict] = {}
    for y, user_game_id, game, platform, n in rows:
        entry = years.setdefault(int(y), {"year": int(y), "total": 0, "games": []})
        entry["total"] += n
        entry["games"].append(
            {
                "user_game_id": user_game_id,
                "game": _game_ref(game, platform),
                "cover_url": game.cover_url,
                "times": n,
            }
        )
    return list(years.values())


def read_stats(db: Session, user_id: int) -> dict:
    by_status = _by_status(db, user_id)
    average, rated = _rating(db, user_id)
    return {
        "total": sum(by_status.values()),
        "by_status": by_status,
        "by_platform": _by_platform(db, user_id),
        "average_rating": average,
        "rated_count": rated,
        "completed_by_year": _completed_by_year(db, user_id),
    }
