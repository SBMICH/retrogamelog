"""Esquemas del registro personal y del historial (H4 a H7).

Las notas solo las ve su dueño. Los errores 422 no repiten lo recibido (ver app/api/errors.py).
"""

import re
from datetime import date, datetime
from typing import Annotated

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from app.models import GameStatus, LogKind, Performance
from app.schemas.catalog import DeviceModelOut, EmulatorOut, GameListItem, PlatformRef
from app.services import user_games as service

INT32_MAX = 2_147_483_647

# strict: solo enteros JSON (no "5", 5.0 ni true).
Rating = Annotated[int, Field(strict=True, ge=1, le=10)]
Priority = Annotated[int, Field(strict=True, ge=1, le=3)]
Note = Annotated[str, Field(max_length=service.MAX_NOTE_LENGTH)]

_ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


def _only_iso_date(value):
    """Solo `YYYY-MM-DD` como texto: Pydantic aceptaría también números (segundos desde 1970) y
    fechas con hora."""
    if not isinstance(value, str) or not _ISO_DATE.fullmatch(value):
        raise ValueError("La fecha debe tener el formato AAAA-MM-DD.")
    return value


IsoDate = Annotated[date, BeforeValidator(_only_iso_date)]


def _check_note(value: str | None) -> str | None:
    # PostgreSQL no admite el carácter NUL en un texto; sin esto sería un error 500.
    if value is not None and "\x00" in value:
        raise ValueError("El texto no puede contener caracteres nulos.")
    # Una nota vacía es lo mismo que no tener nota.
    return value or None


def _check_date(value: date | None) -> date | None:
    if value is not None and value > service.latest_allowed_date():
        raise ValueError("La fecha no puede estar más de un día en el futuro.")
    return value


class _Body(BaseModel):
    # Un campo que no existe es un error, no se ignora en silencio (evita errores de escritura).
    model_config = ConfigDict(extra="forbid")


class UserGameCreate(_Body):
    game_id: Annotated[int, Field(strict=True, ge=1, le=INT32_MAX)]
    status: GameStatus
    status_date: IsoDate | None = None
    rating: Rating | None = None
    notes: Note | None = None
    priority: Priority | None = None

    check_note = field_validator("notes")(_check_note)
    check_date = field_validator("status_date")(_check_date)


class UserGameUpdate(_Body):
    """PATCH: solo cambian los campos enviados; `null` borra rating, notes y priority."""

    status: GameStatus | None = None
    status_date: IsoDate | None = None
    rating: Rating | None = None
    notes: Note | None = None
    priority: Priority | None = None

    check_note = field_validator("notes")(_check_note)
    check_date = field_validator("status_date")(_check_date)

    @field_validator("status")
    @classmethod
    def _status_not_null(cls, value):
        if value is None:
            raise ValueError("El estado no puede ser null.")
        return value

    @model_validator(mode="after")
    def _date_needs_status(self):
        if "status_date" in self.model_fields_set and "status" not in self.model_fields_set:
            raise ValueError("status_date solo se puede enviar junto con status.")
        return self


class LogEntryOut(BaseModel):
    """Una entrada del historial dentro del detalle de un juego."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: LogKind
    entry_date: date
    note: str | None
    created_at: datetime


class LogEntryItem(LogEntryOut):
    """Una entrada del historial con el juego y su consola (GET /me/log)."""

    user_game_id: int
    game: GameListItem


class SetupDevice(BaseModel):
    """El dispositivo de una configuración, con su modelo."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    nickname: str | None
    device_model: DeviceModelOut


class SetupOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    device_id: int
    emulator_id: int | None
    device: SetupDevice
    emulator: EmulatorOut | None
    performance: Performance
    comment: str | None
    created_at: datetime


class UserGameItem(BaseModel):
    """Un juego de mi registro en un listado. Sin la nota (puede ser larga): `has_notes` avisa."""

    id: int
    game: GameListItem
    status: GameStatus
    rating: int | None
    priority: int | None
    has_notes: bool
    created_at: datetime
    updated_at: datetime


class UserGameDetail(UserGameItem):
    notes: str | None
    log: list[LogEntryOut]
    setups: list[SetupOut]


class LogEntryCreate(_Body):
    kind: LogKind
    entry_date: IsoDate | None = None
    note: Note | None = None

    check_note = field_validator("note")(_check_note)
    check_date = field_validator("entry_date")(_check_date)


class LogEntryUpdate(_Body):
    """PATCH: corrige fecha o nota. La fecha no puede ser null; `note: null` borra la nota."""

    entry_date: IsoDate | None = None
    note: Note | None = None

    check_note = field_validator("note")(_check_note)
    check_date = field_validator("entry_date")(_check_date)

    @field_validator("entry_date")
    @classmethod
    def _date_not_null(cls, value):
        if value is None:
            raise ValueError("La fecha no puede ser null.")
        return value


def game_ref(game, platform) -> GameListItem:
    """El juego del catálogo con su consola, como lo muestran el registro y el historial."""
    return GameListItem(
        id=game.id,
        title=game.title,
        platform=PlatformRef.model_validate(platform),
        release_year=game.release_year,
        icon_url=game.icon_url,
    )
