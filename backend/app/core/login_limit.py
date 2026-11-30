"""Límites de intentos de inicio de sesión: por correo y por IP.

El límite por IP funciona igual que el del correo, pero cuenta todos los intentos (correctos o
no) y un inicio correcto no lo reinicia.

Cada intento se anota ANTES de comprobar la contraseña, en una sola sentencia que bloquea la fila.
Si se comprobara primero y se contara después, muchas peticiones simultáneas pasarían todas la
comprobación y podrían probar más contraseñas que el límite. Un inicio correcto borra el contador.

La hora es siempre la de la base de datos.
"""

import math
from datetime import timedelta

from fastapi import Request
from sqlalchemy import and_, case, delete, extract, func, null, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import (
    IP_WINDOW_MINUTES,
    LOGIN_CLEANUP_BATCH,
    LOGIN_LOCK_MINUTES,
    MAX_FAILED_LOGINS,
    MAX_LOGINS_PER_IP,
)
from app.models import LoginAttempt, LoginIpAttempt

LOCK_TIME = timedelta(minutes=LOGIN_LOCK_MINUTES)


def reserve_login_attempt(db: Session, email: str) -> int | None:
    """Anota un intento para el correo y hace commit.

    Devuelve None si el intento puede seguir, o los segundos que faltan si el correo está bloqueado.
    """
    now = func.now()
    # Se empieza de cero si terminó un bloqueo, o si los fallos sueltos son antiguos.
    expired = or_(
        LoginAttempt.locked_until <= now,
        and_(
            LoginAttempt.locked_until.is_(None),
            LoginAttempt.last_attempt_at <= now - LOCK_TIME,
        ),
    )
    statement = (
        insert(LoginAttempt)
        .values(email=email, failures=1, last_attempt_at=now)
        .on_conflict_do_update(
            index_elements=[LoginAttempt.email],
            set_={
                "failures": case((expired, 1), else_=LoginAttempt.failures + 1),
                "locked_until": case(
                    (expired, null()),
                    # Un bloqueo en curso no se alarga con más intentos.
                    (LoginAttempt.locked_until > now, LoginAttempt.locked_until),
                    (LoginAttempt.failures + 1 >= MAX_FAILED_LOGINS, now + LOCK_TIME),
                    else_=null(),
                ),
                "last_attempt_at": now,
            },
        )
        .returning(LoginAttempt.failures, extract("epoch", LoginAttempt.locked_until - now))
    )
    failures, seconds_left = db.execute(statement).one()
    db.commit()

    if failures <= MAX_FAILED_LOGINS:
        return None
    return max(1, math.ceil(seconds_left))


def clear_login_attempts(db: Session, email: str) -> None:
    db.execute(delete(LoginAttempt).where(LoginAttempt.email == email))
    db.commit()


IP_WINDOW = timedelta(minutes=IP_WINDOW_MINUTES)
# Clave que se usa si la petición no trae dirección de cliente.
UNKNOWN_IP = "desconocida"
IP_MAX_LENGTH = 64


def client_ip(request: Request) -> str:
    """La IP del cliente, solo de `request.client.host`.

    Nunca se lee X-Forwarded-For aquí: cualquiera puede mandarla. Detrás de un proxy, Uvicorn
    rellena `client.host` con ella solo si se arranca con --proxy-headers y --forwarded-allow-ips.
    """
    host = request.client.host if request.client else None
    if not host:
        return UNKNOWN_IP
    # PostgreSQL no admite el carácter nulo en un texto, y la columna tiene un máximo.
    return host.replace("\x00", "")[:IP_MAX_LENGTH] or UNKNOWN_IP


def reserve_ip_attempt(db: Session, ip: str) -> int | None:
    """Anota un intento de inicio de sesión de la IP y hace commit.

    Cuenta todos los intentos, correctos o no, y un inicio correcto no lo reinicia. Pasada la
    ventana, el contador vuelve a empezar; los intentos de más no la alargan.
    Devuelve None si el intento puede seguir, o los segundos que faltan para que termine la ventana.
    """
    now = func.now()
    expired = LoginIpAttempt.window_start <= now - IP_WINDOW
    statement = (
        insert(LoginIpAttempt)
        .values(ip=ip, window_start=now, attempts=1)
        .on_conflict_do_update(
            index_elements=[LoginIpAttempt.ip],
            set_={
                "attempts": case((expired, 1), else_=LoginIpAttempt.attempts + 1),
                "window_start": case((expired, now), else_=LoginIpAttempt.window_start),
            },
        )
        .returning(
            LoginIpAttempt.attempts,
            extract("epoch", LoginIpAttempt.window_start + IP_WINDOW - now),
        )
    )
    attempts, seconds_left = db.execute(statement).one()
    db.commit()

    if attempts <= MAX_LOGINS_PER_IP:
        return None
    return max(1, math.ceil(seconds_left))


def purge_expired_attempts(db: Session) -> None:
    """Borra, como mucho, LOGIN_CLEANUP_BATCH filas caducadas de cada tabla de intentos.

    Sin tareas programadas: cada intento de inicio de sesión limpia un poco. Una fila caducada
    nunca cambia un resultado (el siguiente intento empezaría de cero igualmente), así que borrarla
    o no da la misma respuesta. SKIP LOCKED salta las filas que otra petición está usando.
    Hace commit.
    """
    now = func.now()
    expired_emails = (
        select(LoginAttempt.email)
        .where(
            or_(LoginAttempt.locked_until.is_(None), LoginAttempt.locked_until <= now),
            LoginAttempt.last_attempt_at <= now - LOCK_TIME,
        )
        .limit(LOGIN_CLEANUP_BATCH)
        .with_for_update(skip_locked=True)
    )
    db.execute(delete(LoginAttempt).where(LoginAttempt.email.in_(expired_emails)))

    expired_ips = (
        select(LoginIpAttempt.ip)
        .where(LoginIpAttempt.window_start <= now - IP_WINDOW)
        .limit(LOGIN_CLEANUP_BATCH)
        .with_for_update(skip_locked=True)
    )
    db.execute(delete(LoginIpAttempt).where(LoginIpAttempt.ip.in_(expired_ips)))
    db.commit()
