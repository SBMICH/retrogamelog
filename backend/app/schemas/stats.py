"""Esquemas de las estadísticas personales (H9)."""

from pydantic import BaseModel

from app.schemas.catalog import GameListItem, PlatformRef


class StatusCounts(BaseModel):
    """Juegos por estado: siempre las cuatro claves, con 0 si no hay."""

    playing: int
    backlog: int
    completed: int
    dropped: int


class PlatformCount(BaseModel):
    platform: PlatformRef
    count: int


class CompletedGame(BaseModel):
    """Un juego terminado en un año. `times` es cuántas veces se terminó ese año."""

    user_game_id: int
    game: GameListItem
    cover_url: str | None
    times: int


class CompletedYear(BaseModel):
    year: int
    # Cuenta las veces, no los juegos: A dos veces y B una dan 3.
    total: int
    games: list[CompletedGame]


class Stats(BaseModel):
    total: int
    by_status: StatusCounts
    by_platform: list[PlatformCount]
    # Escala de la base (1 a 10), un decimal. `null` si ningún juego tiene calificación.
    average_rating: float | None
    rated_count: int
    completed_by_year: list[CompletedYear]
