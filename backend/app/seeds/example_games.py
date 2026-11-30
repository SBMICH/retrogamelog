"""Comando `python -m app.seeds.example_games`: juegos y consolas INVENTADOS para desarrollo y pruebas.

Sirve para trabajar sin la clave de RetroAchievements. Todo es ficticio (ni marcas ni títulos
reales, ni ROMs) y lleva la fuente "ejemplo", así que se distingue del catálogo real y nunca
provoca llamadas a RetroAchievements. Es idempotente: solo inserta lo que falta, sin modificar ni
borrar nada. Se niega a correr si la base no está en esta máquina.
"""

import os
import sys
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.dev_user import (
    ALLOWED_URL_PARAMETERS,
    LOCAL_HOSTS,
    LOOPBACK_ADDRESSES,
    NOT_LOCAL,
    VARIABLES_THAT_REDIRECT,
    connected_address,
)
from app.models import Game, GameGenre, Genre, Platform

SOURCE = "ejemplo"

# (id en la fuente, nombre, abreviatura, fabricante)
PLATFORMS = [
    ("1", "Consola Pixelada 8 bits", "CP8", "Estudios Luciérnaga"),
    ("2", "SuperPixel 16", "SP16", "Estudios Luciérnaga"),
    ("3", "Portátil Cuadrito", "PCU", "Taller del Faro"),
]

# (id en la fuente, consola, título, año, desarrollador, género, con detalles ya descargados)
# Los títulos llevan acentos, eñes, "%" y "_" a propósito, para probar la búsqueda.
GAMES = [
    ("1", "1", "Aventura en la Montaña Ñandú", 1989, "Taller del Faro", "Aventura", True),
    ("2", "1", "Cañón Espacial", 1990, "Estudios Luciérnaga", "Disparos", True),
    ("3", "1", "100% Héroe", 1991, "Estudios Luciérnaga", "Plataformas", True),
    ("4", "1", "Rana_Saltarina", 1991, "Taller del Faro", "Plataformas", True),
    ("5", "1", "Laberinto de Cristal", None, None, None, False),
    ("6", "2", "Carrera de Caracoles Turbo", 1993, "Taller del Faro", "Carreras", True),
    ("7", "2", "Leyenda del Dragón Verde", 1994, "Estudios Luciérnaga", "Rol", True),
    ("8", "2", "Música de Cañaveral", 1994, "Estudios Luciérnaga", "Música", True),
    ("9", "2", "Aventura en la Montaña Ñandú II", 1995, "Taller del Faro", "Aventura", True),
    ("10", "2", "Torre de Bloques", None, None, None, False),
    ("11", "3", "Piedras Mágicas", 1996, "Estudios Luciérnaga", "Puzle", True),
    ("12", "3", "El Pingüino Aventurero", 1997, "Taller del Faro", "Plataformas", True),
    ("13", "3", "Pingüino Gigante", 1997, "Taller del Faro", "Plataformas", True),
]


@dataclass(frozen=True)
class LoadResult:
    new_platforms: int
    new_genres: int
    new_games: int
    existing_games: int


def refusal_reason(environ: Mapping[str, str]) -> str | None:
    """Por qué no se pueden cargar los datos en este entorno, o None si se puede."""
    if environ.get("APP_ENV") != "development":
        return "Solo funciona con APP_ENV=development."
    if "RENDER" in environ:
        return "Este entorno es un servidor de Render: no se cargan datos de ejemplo."
    if any(environ.get(name) for name in VARIABLES_THAT_REDIRECT):
        return f"Quita las variables {', '.join(VARIABLES_THAT_REDIRECT)} antes de continuar."
    try:
        url = make_url(environ.get("DATABASE_URL", ""))
    except Exception:  # noqa: BLE001
        # El error original puede citar la URL, con su contraseña.
        return "DATABASE_URL falta o no es válida."
    if url.host not in LOCAL_HOSTS:
        return NOT_LOCAL
    if set(url.query) - ALLOWED_URL_PARAMETERS:
        allowed = ", ".join(sorted(ALLOWED_URL_PARAMETERS))
        return f"DATABASE_URL solo puede llevar estos parámetros: {allowed}."
    return None


def load_example_games(session: Session) -> LoadResult:
    """Inserta en la sesión lo que falte. El commit es de quien llama."""
    platforms = {
        platform.external_id: platform
        for platform in session.scalars(select(Platform).where(Platform.source == SOURCE))
    }
    new_platforms = 0
    for external_id, name, short_name, manufacturer in PLATFORMS:
        if external_id not in platforms:
            platforms[external_id] = Platform(
                name=name,
                short_name=short_name,
                manufacturer=manufacturer,
                source=SOURCE,
                external_id=external_id,
            )
            session.add(platforms[external_id])
            new_platforms += 1
    session.flush()

    genres = {genre.name: genre for genre in session.scalars(select(Genre))}
    new_genres = 0
    for genre_name in sorted({row[5] for row in GAMES if row[5]}):
        if genre_name not in genres:
            genres[genre_name] = Genre(name=genre_name)
            session.add(genres[genre_name])
            new_genres += 1
    session.flush()

    existing = {
        game.external_id
        for game in session.scalars(select(Game).where(Game.source == SOURCE))
    }
    new_games = 0
    for external_id, platform_key, title, year, developer, genre_name, has_details in GAMES:
        if external_id in existing:
            continue
        game = Game(
            platform_id=platforms[platform_key].id,
            title=title,
            release_year=year,
            developer=developer,
            source=SOURCE,
            external_id=external_id,
            details_fetched_at=datetime.now(UTC) if has_details else None,
        )
        session.add(game)
        session.flush()
        if genre_name:
            session.add(GameGenre(game_id=game.id, genre_id=genres[genre_name].id))
        new_games += 1
    session.flush()

    return LoadResult(new_platforms, new_genres, new_games, len(GAMES) - new_games)


def main() -> int:
    reason = refusal_reason(os.environ)
    if reason:
        print(f"No se cargaron los datos. {reason}", file=sys.stderr)
        return 2

    # Se importa aquí: crear la conexión exige un DATABASE_URL ya comprobado.
    from app.db.session import SessionLocal

    try:
        with SessionLocal() as db:
            # Segunda barrera, que no depende de cómo esté escrita la URL.
            if connected_address(db) not in LOOPBACK_ADDRESSES:
                print(f"No se cargaron los datos. {NOT_LOCAL}", file=sys.stderr)
                return 2
            result = load_example_games(db)
            db.commit()
    except SQLAlchemyError as error:
        print(
            f"Falló la base de datos ({type(error).__name__}). "
            "Comprueba que está en marcha y migrada (alembic upgrade head).",
            file=sys.stderr,
        )
        return 1

    print(
        f"Consolas de ejemplo: {result.new_platforms} nuevas. Géneros: {result.new_genres} nuevos. "
        f"Juegos de ejemplo: {result.new_games} nuevos, {result.existing_games} ya existían."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
