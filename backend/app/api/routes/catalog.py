"""Listados públicos y de solo lectura del catálogo: consolas, géneros, modelos y emuladores."""

from fastapi import APIRouter
from sqlalchemy import select

from app.api.deps import DbSession
from app.api.pagination import Page, Pagination, build_page, paginate
from app.models import DeviceModel, Emulator, Genre, Platform
from app.schemas.catalog import DeviceModelOut, EmulatorOut, GenreOut, PlatformOut

router = APIRouter(tags=["catálogo"])


@router.get("/platforms", response_model=Page[PlatformOut])
def list_platforms(db: DbSession, params: Pagination) -> dict:
    rows, total = paginate(db, select(Platform).order_by(Platform.name, Platform.id), params)
    return build_page([row[0] for row in rows], total, params)


@router.get("/genres", response_model=Page[GenreOut])
def list_genres(db: DbSession, params: Pagination) -> dict:
    rows, total = paginate(db, select(Genre).order_by(Genre.name, Genre.id), params)
    return build_page([row[0] for row in rows], total, params)


@router.get("/device-models", response_model=Page[DeviceModelOut])
def list_device_models(db: DbSession, params: Pagination) -> dict:
    statement = select(DeviceModel).order_by(DeviceModel.name, DeviceModel.id)
    rows, total = paginate(db, statement, params)
    return build_page([row[0] for row in rows], total, params)


@router.get("/emulators", response_model=Page[EmulatorOut])
def list_emulators(db: DbSession, params: Pagination) -> dict:
    rows, total = paginate(db, select(Emulator).order_by(Emulator.name, Emulator.id), params)
    return build_page([row[0] for row in rows], total, params)
