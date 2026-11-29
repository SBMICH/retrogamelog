"""Ayudas compartidas por los tests de dispositivos y configuraciones (no contiene tests)."""

from app.models import DeviceModel, Emulator

DISPOSITIVOS = "/api/v1/me/devices"
CONFIGURACIONES = "/api/v1/me/setups"


def crear_modelo(db, marca="Marca", nombre="Portátil Uno") -> DeviceModel:
    modelo = DeviceModel(brand=marca, name=nombre)
    db.add(modelo)
    db.commit()
    return modelo


def crear_emulador(db, nombre="Emulador Uno") -> Emulator:
    emulador = Emulator(name=nombre)
    db.add(emulador)
    db.commit()
    return emulador


def agregar_dispositivo(client, cabeceras, modelo_id, **campos):
    return client.post(
        DISPOSITIVOS, json={"device_model_id": modelo_id, **campos}, headers=cabeceras
    )


def dispositivo(client, cabeceras, modelo_id, **campos) -> dict:
    """Crea un dispositivo, comprueba el 201 y devuelve su JSON."""
    respuesta = agregar_dispositivo(client, cabeceras, modelo_id, **campos)
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()


def ruta_configuraciones(registro_id) -> str:
    return f"/api/v1/me/games/{registro_id}/setups"


def agregar_configuracion(client, cabeceras, registro_id, **campos):
    return client.post(ruta_configuraciones(registro_id), json=campos, headers=cabeceras)


def configuracion(client, cabeceras, registro_id, **campos) -> dict:
    """Crea una configuración, comprueba el 201 y devuelve su JSON."""
    respuesta = agregar_configuracion(client, cabeceras, registro_id, **campos)
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()
