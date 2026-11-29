"""Dispositivos del usuario y configuraciones de juego (H8).

Las rutas de `app/api/routes/me_devices.py` solo traducen HTTP; aquí vive la lógica. Todo se
filtra por el usuario autenticado: lo ajeno se trata como si no existiera.
"""

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.models import Device, DeviceModel, Emulator, PlaySetup, UserGame
from app.services.user_games import flush_or_fail


class InvalidReference(Exception):
    """El modelo, el dispositivo o el emulador del cuerpo no existe (400)."""


class DeviceInUse(Exception):
    """El dispositivo tiene configuraciones asociadas y no se puede borrar (409)."""


# --- Dispositivos --------------------------------------------------------------------------------


def devices_select(user_id: int) -> Select:
    return (
        select(Device, DeviceModel)
        .join(DeviceModel, DeviceModel.id == Device.device_model_id)
        .where(Device.user_id == user_id)
    )


def model_ref(model: DeviceModel) -> dict:
    return {"id": model.id, "brand": model.brand, "name": model.name}


def device_item(device: Device, model: DeviceModel) -> dict:
    return {
        "id": device.id,
        "device_model": model_ref(model),
        "nickname": device.nickname,
        "created_at": device.created_at,
    }


def read_device(db: Session, user_id: int, device_id: int) -> dict:
    row = db.execute(devices_select(user_id).where(Device.id == device_id)).one()
    return device_item(*row)


def require_model(db: Session, device_model_id: int) -> None:
    if db.get(DeviceModel, device_model_id) is None:
        raise InvalidReference("El modelo de dispositivo no existe.")


def lock_device(
    db: Session, user_id: int, device_id: int, *, deleting: bool = True
) -> Device | None:
    """El dispositivo del usuario con la fila bloqueada para borrarla o, con `deleting=False`,
    para modificarla (`FOR NO KEY UPDATE`: no hace esperar a quien crea configuraciones)."""
    return db.scalar(
        select(Device)
        .where(Device.id == device_id, Device.user_id == user_id)
        .with_for_update(key_share=not deleting)
        .execution_options(populate_existing=True)
    )


def lock_device_shared(db: Session, user_id: int, device_id: int) -> Device:
    """El dispositivo del usuario con un bloqueo que impide borrarlo mientras se usa.

    Quien borre el dispositivo a la vez espera: así no puede quedar una configuración apuntando a
    un dispositivo que se acaba de borrar. No existe o es ajeno: `InvalidReference`, sin distinguir.
    """
    device = db.scalar(
        select(Device)
        .where(Device.id == device_id, Device.user_id == user_id)
        .with_for_update(read=True, key_share=True)
        .execution_options(populate_existing=True)
    )
    if device is None:
        raise InvalidReference("El dispositivo no existe o no es tuyo.")
    return device


def add_device(db: Session, user_id: int, device_model_id: int, nickname: str | None) -> Device:
    """Crea el dispositivo. No hace commit."""
    require_model(db, device_model_id)
    device = Device(user_id=user_id, device_model_id=device_model_id, nickname=nickname)
    db.add(device)
    flush_or_fail(db)
    return device


def update_device(db: Session, device: Device, changes: dict) -> None:
    """Aplica solo los campos enviados. `device` debe venir de `lock_device`. No hace commit."""
    if "device_model_id" in changes:
        require_model(db, changes["device_model_id"])
    for field, value in changes.items():
        setattr(device, field, value)
    flush_or_fail(db)


def delete_device(db: Session, device: Device) -> None:
    """Borra el dispositivo, salvo que tenga configuraciones. `device` debe venir de `lock_device`.

    La clave foránea de `play_setups.device_id` es diferida (se comprueba al hacer commit), así que
    se mira aquí de forma explícita: con el dispositivo bloqueado no puede aparecer otra
    configuración mientras tanto (ver `lock_device_shared`).
    """
    in_use = db.scalar(select(PlaySetup.id).where(PlaySetup.device_id == device.id).limit(1))
    if in_use is not None:
        raise DeviceInUse
    db.delete(device)
    flush_or_fail(db)


# --- Configuraciones -----------------------------------------------------------------------------


def setups_select() -> Select:
    return (
        select(PlaySetup, Device, DeviceModel, Emulator)
        .join(Device, Device.id == PlaySetup.device_id)
        .join(DeviceModel, DeviceModel.id == Device.device_model_id)
        .outerjoin(Emulator, Emulator.id == PlaySetup.emulator_id)
    )


def setup_item(setup: PlaySetup, device: Device, model: DeviceModel, emulator: Emulator | None) -> dict:
    return {
        "id": setup.id,
        "device_id": setup.device_id,
        "emulator_id": setup.emulator_id,
        "device": {
            "id": device.id,
            "nickname": device.nickname,
            "device_model": model_ref(model),
        },
        "emulator": None if emulator is None else {"id": emulator.id, "name": emulator.name},
        "performance": setup.performance,
        "comment": setup.comment,
        "created_at": setup.created_at,
    }


def list_setups(db: Session, user_game_id: int) -> list[dict]:
    """Las configuraciones de un juego del registro, por ID."""
    rows = db.execute(
        setups_select().where(PlaySetup.user_game_id == user_game_id).order_by(PlaySetup.id)
    ).all()
    return [setup_item(*row) for row in rows]


def read_setup(db: Session, setup_id: int) -> dict:
    row = db.execute(setups_select().where(PlaySetup.id == setup_id)).one()
    return setup_item(*row)


def require_emulator(db: Session, emulator_id: int) -> None:
    if db.get(Emulator, emulator_id) is None:
        raise InvalidReference("El emulador no existe.")


def add_setup(
    db: Session,
    user_id: int,
    user_game: UserGame,
    device_id: int,
    performance,
    emulator_id: int | None,
    comment: str | None,
) -> PlaySetup:
    """Crea la configuración. `user_game` debe venir de `lock_user_game_shared`. No hace commit."""
    lock_device_shared(db, user_id, device_id)
    if emulator_id is not None:
        require_emulator(db, emulator_id)
    setup = PlaySetup(
        user_game_id=user_game.id,
        device_id=device_id,
        emulator_id=emulator_id,
        performance=performance,
        comment=comment,
    )
    db.add(setup)
    flush_or_fail(db)
    return setup


def lock_setup(db: Session, user_id: int, setup_id: int) -> PlaySetup | None:
    """La configuración del usuario, con la fila bloqueada. `None` si no existe o es ajena."""
    return db.scalar(
        select(PlaySetup)
        .join(UserGame, UserGame.id == PlaySetup.user_game_id)
        .where(PlaySetup.id == setup_id, UserGame.user_id == user_id)
        .with_for_update(of=PlaySetup)
        .execution_options(populate_existing=True)
    )


def update_setup(db: Session, user_id: int, setup: PlaySetup, changes: dict) -> None:
    """Aplica solo los campos enviados. `setup` debe venir de `lock_setup`. No hace commit."""
    if "device_id" in changes:
        lock_device_shared(db, user_id, changes["device_id"])
    if changes.get("emulator_id") is not None:
        require_emulator(db, changes["emulator_id"])
    for field, value in changes.items():
        setattr(setup, field, value)
    flush_or_fail(db)
