"""Esquemas de dispositivos y configuraciones de juego (H8).

Los comentarios solo los ve su dueño. Los errores 422 no repiten lo recibido (ver app/api/errors.py).
"""

import unicodedata
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import Performance
from app.schemas.catalog import DeviceModelOut
from app.schemas.user_games import INT32_MAX, Note, SetupDevice, _Body, _check_note

# strict: solo enteros JSON (no "5", 5.0 ni true).
RefId = Annotated[int, Field(strict=True, ge=1, le=INT32_MAX)]

# Categorías Unicode no permitidas: control (Cc), separador de línea (Zl), de párrafo (Zp) y de
# formato (Cf, como U+202E, que invierte el sentido del texto).
_FORBIDDEN_CATEGORIES = {"Cc", "Zl", "Zp", "Cf"}


def _check_nickname(value: str | None) -> str | None:
    if value is not None and any(unicodedata.category(c) in _FORBIDDEN_CATEGORIES for c in value):
        raise ValueError("El apodo no puede contener caracteres de control ni de formato.")
    if value is None:
        return None
    # Sin espacios en los extremos; un apodo vacío o solo de espacios es lo mismo que no tenerlo.
    return value.strip() or None


def _not_null(value):
    if value is None:
        raise ValueError("Este campo no puede ser null.")
    return value


Nickname = Annotated[str, Field(max_length=100)]


class DeviceCreate(_Body):
    device_model_id: RefId
    nickname: Nickname | None = None

    check_nickname = field_validator("nickname")(_check_nickname)


class DeviceUpdate(_Body):
    """PATCH: solo cambian los campos enviados; `nickname: null` borra el apodo."""

    device_model_id: RefId | None = None
    nickname: Nickname | None = None

    check_nickname = field_validator("nickname")(_check_nickname)
    check_model = field_validator("device_model_id")(_not_null)


class DeviceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    device_model: DeviceModelOut
    nickname: str | None
    created_at: datetime


class SetupCreate(_Body):
    device_id: RefId
    performance: Performance
    emulator_id: RefId | None = None
    comment: Note | None = None

    check_comment = field_validator("comment")(_check_note)


class SetupUpdate(_Body):
    """PATCH: solo cambian los campos enviados; `emulator_id` y `comment` aceptan `null`."""

    device_id: RefId | None = None
    performance: Performance | None = None
    emulator_id: RefId | None = None
    comment: Note | None = None

    check_comment = field_validator("comment")(_check_note)
    check_device = field_validator("device_id")(_not_null)
    check_performance = field_validator("performance")(_not_null)


__all__ = [
    "DeviceCreate",
    "DeviceOut",
    "DeviceUpdate",
    "SetupCreate",
    "SetupDevice",
    "SetupUpdate",
]
