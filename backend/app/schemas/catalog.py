from datetime import datetime

from pydantic import BaseModel, ConfigDict


class PlatformOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    short_name: str | None
    manufacturer: str | None


class PlatformRef(BaseModel):
    """La consola dentro de un juego."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    short_name: str | None


class GenreOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class DeviceModelOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    brand: str
    name: str


class EmulatorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class GameListItem(BaseModel):
    id: int
    title: str
    platform: PlatformRef
    release_year: int | None
    icon_url: str | None


class GameOut(BaseModel):
    """Ficha de un juego. Lista explícita de campos: source y external_id no salen."""

    id: int
    title: str
    platform: PlatformRef
    release_year: int | None
    developer: str | None
    genres: list[GenreOut]
    icon_url: str | None
    cover_url: str | None
    has_details: bool
    details_fetched_at: datetime | None
