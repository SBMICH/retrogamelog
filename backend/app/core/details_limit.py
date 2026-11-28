"""Límite de descargas de detalles por usuario.

Cada descarga que va a llamar a la API externa se anota ANTES de llamar, en una sola sentencia
atómica (como en login_limit). Pasada la ventana, el contador vuelve a empezar. Los intentos de
más no alargan la espera: la ventana empieza con la primera petición y no se mueve.

La hora es siempre la de la base de datos.
"""

import math
from datetime import timedelta

from sqlalchemy import case, extract, func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import DETAILS_WINDOW_MINUTES, MAX_DETAILS_REQUESTS
from app.models import DetailsUsage

WINDOW = timedelta(minutes=DETAILS_WINDOW_MINUTES)


def reserve_details_request(db: Session, user_id: int) -> int | None:
    """Anota una descarga del usuario. No hace commit: quien llama decide la transacción.

    Devuelve None si puede seguir, o los segundos que faltan para que se reinicie la ventana.
    """
    now = func.now()
    expired = DetailsUsage.window_start <= now - WINDOW
    statement = (
        insert(DetailsUsage)
        .values(user_id=user_id, window_start=now, requests=1)
        .on_conflict_do_update(
            index_elements=[DetailsUsage.user_id],
            set_={
                "requests": case((expired, 1), else_=DetailsUsage.requests + 1),
                "window_start": case((expired, now), else_=DetailsUsage.window_start),
            },
        )
        .returning(
            DetailsUsage.requests,
            extract("epoch", DetailsUsage.window_start + WINDOW - now),
        )
    )
    requests, seconds_left = db.execute(statement).one()
    if requests <= MAX_DETAILS_REQUESTS:
        return None
    return max(1, math.ceil(seconds_left))
