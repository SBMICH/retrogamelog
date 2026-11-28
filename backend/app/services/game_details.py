"""Descarga perezosa de los detalles de un juego (POST /games/{id}/details).

Orden de las comprobaciones, pensado para gastar lo mínimo de la cuota externa:
1. Se bloquea la fila del juego (SELECT ... FOR UPDATE). Una segunda petición simultánea espera
   aquí (hasta 10 segundos; pasado ese tiempo, 409) y, al entrar, ya encuentra los detalles
   guardados: solo hay una llamada externa. Si la primera falla, las que esperaban entran de una
   en una y cada una hace su propia llamada (corta: máximo 2 intentos de 5 segundos), pero las que
   no entran en 10 segundos reciben 409; así el número de llamadas y de espera queda acotado.
2. Si ya están guardados, o el juego no viene de RetroAchievements, se responde sin más.
3. Sin clave de la API: 503. Con el límite del usuario agotado: 429.
4. Se llama a la API. Si falla: 502, y la petición cuenta para el límite aunque falle.

Nunca se escribe la clave en ningún mensaje, y los errores de la API no se repiten al cliente.
"""

import logging
from collections.abc import Callable

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.config import DETAILS_LOCK_TIMEOUT_SECONDS
from app.core.details_limit import reserve_details_request
from app.importers.catalog import SOURCE as RETROACHIEVEMENTS
from app.importers.client import RetroAchievementsError
from app.importers.settings import get_importer_settings
from app.models import Game, GameGenre, Genre, Platform
from app.services.ra_game import GameDetailsClient, RemoteGameDetails

logger = logging.getLogger(__name__)

ClientFactory = Callable[[str], GameDetailsClient]

# Variable de módulo para poder bajarla en los tests.
LOCK_TIMEOUT_SECONDS = DETAILS_LOCK_TIMEOUT_SECONDS
LOCK_NOT_AVAILABLE = "55P03"


def ensure_details(
    db: Session, game_id: int, user_id: int, client_factory: ClientFactory
) -> None:
    """Deja guardados los detalles del juego si hace falta. Hace commit cuando escribe."""
    game = _lock_game(db, game_id)
    if game is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="El juego no existe.")
    if game.details_fetched_at is not None or game.source != RETROACHIEVEMENTS:
        return

    try:
        api_key = get_importer_settings().api_key
    except RuntimeError:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La descarga de detalles no está configurada en este servidor.",
        ) from None

    retry_after = reserve_details_request(db, user_id)
    if retry_after is not None:
        db.commit()
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Demasiadas descargas de detalles. Inténtalo más tarde.",
            headers={"Retry-After": str(retry_after)},
        )

    platform = db.get(Platform, game.platform_id)
    try:
        with client_factory(api_key) as client:
            details = client.get_game_details(int(game.external_id))
        if platform is None or details.console_id != _console_id(platform):
            raise RetroAchievementsError("La consola de la respuesta no coincide con la del juego.")
    except (RetroAchievementsError, ValueError, TypeError) as error:
        # Se conserva la anotación del límite y se suelta el bloqueo. El mensaje del error nunca
        # lleva la clave (ver importers/client.py), pero tampoco se repite al cliente.
        db.commit()
        logger.warning("Falló la descarga de detalles del juego %d: %s", game_id, error)
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            detail="No se pudieron obtener los detalles desde RetroAchievements.",
        ) from None

    _store(db, game, details)
    db.commit()


def _lock_game(db: Session, game_id: int) -> Game | None:
    """Bloquea la fila del juego, esperando como mucho DETAILS_LOCK_TIMEOUT_SECONDS.

    Si otra petición sigue descargando pasado ese tiempo, responde 409 sin haber contado para el
    límite del usuario (el límite se anota después). Solo el error "bloqueo no disponible"
    (SQLSTATE 55P03) se convierte en 409: cualquier otro error de la base sigue su camino.
    """
    # SET LOCAL solo dura esta transacción. set_config admite parámetros; SET, no.
    db.execute(
        select(func.set_config("lock_timeout", f"{int(LOCK_TIMEOUT_SECONDS * 1000)}ms", True))
    )
    try:
        return db.scalar(select(Game).where(Game.id == game_id).with_for_update())
    except OperationalError as error:
        if getattr(error.orig, "sqlstate", None) != LOCK_NOT_AVAILABLE:
            raise
        # Tras el error la transacción queda abortada: se deshace para dejar la sesión usable.
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Descarga en curso; inténtalo de nuevo en unos segundos.",
        ) from None


def _console_id(platform: Platform) -> int | None:
    if platform.source == RETROACHIEVEMENTS and (platform.external_id or "").isdigit():
        return int(platform.external_id)
    return None


def _store(db: Session, game: Game, details: RemoteGameDetails) -> None:
    game.release_year = details.release_year
    game.developer = details.developer
    game.cover_url = details.cover_url
    # Un icono vacío o inválido no borra el que ya había (como hace el importador).
    if details.icon_url is not None:
        game.icon_url = details.icon_url
    game.details_fetched_at = func.now()

    if details.genre is not None:
        # ON CONFLICT: dos juegos distintos pueden crear el mismo género a la vez.
        db.execute(insert(Genre).values(name=details.genre).on_conflict_do_nothing())
        genre_id = db.scalar(select(Genre.id).where(Genre.name == details.genre))
        db.execute(
            insert(GameGenre)
            .values(game_id=game.id, genre_id=genre_id)
            .on_conflict_do_nothing()
        )
