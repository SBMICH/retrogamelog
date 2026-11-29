"""Mis dispositivos y cómo corrió cada juego (H8). Todo se filtra por el usuario autenticado: lo
ajeno es 404 en la URL y 400 en el cuerpo (sin distinguir si no existe o no es tuyo)."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Response, status
from sqlalchemy import delete, select

from app.api.deps import CurrentUser, DbSession
from app.api.pagination import Page, Pagination, build_page, paginate
from app.models import Device, PlaySetup, UserGame
from app.schemas.devices import (
    DeviceCreate,
    DeviceOut,
    DeviceUpdate,
    SetupCreate,
    SetupUpdate,
)
from app.schemas.user_games import INT32_MAX, SetupOut
from app.services import devices as service
from app.services import user_games as games_service

router = APIRouter(
    prefix="/me",
    tags=["mis dispositivos"],
    responses={401: {"description": "Falta el token o no es válido"}},
)

Id = Annotated[int, Path(ge=1, le=INT32_MAX)]

DEVICE_NOT_FOUND = "No existe ese dispositivo."
SETUP_NOT_FOUND = "No existe esa configuración."
BAD_REFERENCE = {400: {"description": "El dispositivo, el modelo o el emulador no existe"}}


def _bad_request(error: service.InvalidReference) -> HTTPException:
    return HTTPException(status.HTTP_400_BAD_REQUEST, str(error))


# --- Dispositivos --------------------------------------------------------------------------------


@router.get("/devices", response_model=Page[DeviceOut])
def list_my_devices(user: CurrentUser, db: DbSession, pagination: Pagination) -> dict:
    statement = service.devices_select(user.id).order_by(Device.id)
    rows, total = paginate(db, statement, pagination)
    return build_page([service.device_item(*row) for row in rows], total, pagination)


@router.post(
    "/devices",
    response_model=DeviceOut,
    status_code=status.HTTP_201_CREATED,
    responses=BAD_REFERENCE,
)
def add_my_device(body: DeviceCreate, user: CurrentUser, db: DbSession) -> DeviceOut:
    try:
        device = service.add_device(db, user.id, body.device_model_id, body.nickname)
    except service.InvalidReference as error:
        raise _bad_request(error) from None
    item = DeviceOut.model_validate(service.read_device(db, user.id, device.id))
    db.commit()
    return item


@router.patch(
    "/devices/{device_id}",
    response_model=DeviceOut,
    responses={**BAD_REFERENCE, 404: {"description": "No existe o no es tuyo"}},
)
def update_my_device(
    device_id: Id, body: DeviceUpdate, user: CurrentUser, db: DbSession
) -> DeviceOut:
    device = service.lock_device(db, user.id, device_id, deleting=False)
    if device is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, DEVICE_NOT_FOUND)
    changes = {field: getattr(body, field) for field in body.model_fields_set}
    try:
        service.update_device(db, device, changes)
    except service.InvalidReference as error:
        db.rollback()
        raise _bad_request(error) from None
    item = DeviceOut.model_validate(service.read_device(db, user.id, device_id))
    db.commit()
    return item


@router.delete(
    "/devices/{device_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        404: {"description": "No existe o no es tuyo"},
        409: {"description": "Tiene configuraciones asociadas"},
    },
)
def delete_my_device(device_id: Id, user: CurrentUser, db: DbSession) -> Response:
    device = service.lock_device(db, user.id, device_id)
    if device is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, DEVICE_NOT_FOUND)
    try:
        service.delete_device(db, device)
    except service.DeviceInUse:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, "El dispositivo tiene configuraciones asociadas."
        ) from None
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Configuraciones -----------------------------------------------------------------------------


@router.post(
    "/games/{user_game_id}/setups",
    response_model=SetupOut,
    status_code=status.HTTP_201_CREATED,
    responses={**BAD_REFERENCE, 404: {"description": "El juego no está en tu registro"}},
)
def add_my_setup(
    user_game_id: Id, body: SetupCreate, user: CurrentUser, db: DbSession
) -> SetupOut:
    # El bloqueo compartido impide que el juego se borre mientras se inserta la configuración.
    user_game = games_service.lock_user_game_shared(db, user.id, user_game_id)
    if user_game is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No está en tu registro.")
    try:
        setup = service.add_setup(
            db, user.id, user_game, body.device_id, body.performance, body.emulator_id, body.comment
        )
    except service.InvalidReference as error:
        db.rollback()
        raise _bad_request(error) from None
    # La respuesta se arma antes del commit, con el juego bloqueado: no depende de que siga existiendo.
    item = SetupOut.model_validate(service.read_setup(db, setup.id))
    db.commit()
    return item


@router.patch(
    "/setups/{setup_id}",
    response_model=SetupOut,
    responses={**BAD_REFERENCE, 404: {"description": "No existe o no es tuya"}},
)
def update_my_setup(setup_id: Id, body: SetupUpdate, user: CurrentUser, db: DbSession) -> SetupOut:
    setup = service.lock_setup(db, user.id, setup_id)
    if setup is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, SETUP_NOT_FOUND)
    changes = {field: getattr(body, field) for field in body.model_fields_set}
    try:
        service.update_setup(db, user.id, setup, changes)
    except service.InvalidReference as error:
        db.rollback()
        raise _bad_request(error) from None
    item = SetupOut.model_validate(service.read_setup(db, setup_id))
    db.commit()
    return item


@router.delete(
    "/setups/{setup_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"description": "No existe o no es tuya"}},
)
def delete_my_setup(setup_id: Id, user: CurrentUser, db: DbSession) -> Response:
    owned = select(UserGame.id).where(UserGame.user_id == user.id)
    result = db.execute(
        delete(PlaySetup).where(PlaySetup.id == setup_id, PlaySetup.user_game_id.in_(owned))
    )
    if result.rowcount == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, SETUP_NOT_FOUND)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
