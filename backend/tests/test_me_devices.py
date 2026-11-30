"""Mis dispositivos: listar, agregar, corregir y borrar (H8)."""

import pytest
from catalog_fakes import client, crear_consola, crear_juego, sesion, sin_red  # noqa: F401
from devices_fakes import (
    DISPOSITIVOS,
    agregar_dispositivo,
    configuracion,
    crear_modelo,
    dispositivo,
)
from registro_fakes import agregado
from sqlalchemy import func, select, text

from app.models import Device, PlaySetup


@pytest.fixture
def modelo(db):
    return crear_modelo(db)


@pytest.fixture
def registro_de(client, db):
    """Devuelve una función que agrega un juego al registro de unas cabeceras."""
    juego = crear_juego(db, "Juego de prueba", crear_consola(db, "Consola Uno", external_id="7"))

    def agregar(cabeceras) -> dict:
        return agregado(client, cabeceras, juego.id)

    return agregar


# --- Sesión obligatoria --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "metodo, ruta",
    [
        ("GET", DISPOSITIVOS),
        ("POST", DISPOSITIVOS),
        ("PATCH", f"{DISPOSITIVOS}/1"),
        ("DELETE", f"{DISPOSITIVOS}/1"),
    ],
)
def test_todo_exige_sesion(client, metodo, ruta):
    assert client.request(metodo, ruta).status_code == 401


# --- Agregar y listar ----------------------------------------------------------------------------


def test_agregar_responde_201_con_el_dispositivo(client, modelo):
    cabeceras = sesion(client)

    respuesta = agregar_dispositivo(client, cabeceras, modelo.id, nickname="La morada")

    assert respuesta.status_code == 201
    cuerpo = respuesta.json()
    assert set(cuerpo) == {"id", "device_model", "nickname", "created_at"}
    assert cuerpo["nickname"] == "La morada"
    assert cuerpo["device_model"] == {"id": modelo.id, "brand": "Marca", "name": "Portátil Uno"}


def test_el_apodo_es_opcional(client, modelo):
    cabeceras = sesion(client)
    assert dispositivo(client, cabeceras, modelo.id)["nickname"] is None


def test_un_modelo_que_no_existe_es_400(client, modelo, db):
    cabeceras = sesion(client)

    respuesta = agregar_dispositivo(client, cabeceras, modelo.id + 999)

    assert respuesta.status_code == 400
    assert db.scalar(select(func.count()).select_from(Device)) == 0


def test_el_listado_es_mio_y_va_por_id_con_paginacion(client, modelo):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    primero = dispositivo(client, ana, modelo.id, nickname="Uno")
    dispositivo(client, beto, modelo.id, nickname="De Beto")
    segundo = dispositivo(client, ana, modelo.id, nickname="Dos")
    tercero = dispositivo(client, ana, modelo.id)

    pagina = client.get(DISPOSITIVOS, headers=ana).json()

    assert [d["id"] for d in pagina["items"]] == [primero["id"], segundo["id"], tercero["id"]]
    assert (pagina["total"], pagina["page"], pagina["size"]) == (3, 1, 20)
    assert pagina["items"][0] == primero

    sueltos = client.get(DISPOSITIVOS, params={"size": 2, "page": 2}, headers=ana).json()
    assert [d["id"] for d in sueltos["items"]] == [tercero["id"]]
    assert sueltos["total"] == 3


@pytest.mark.parametrize("params", [{"page": 0}, {"size": 0}, {"size": 101}])
def test_la_paginacion_fuera_de_rango_es_422(client, params):
    cabeceras = sesion(client)
    assert client.get(DISPOSITIVOS, params=params, headers=cabeceras).status_code == 422


# --- Validación del cuerpo -----------------------------------------------------------------------


@pytest.mark.parametrize(
    "cuerpo",
    [
        {},
        {"device_model_id": None},
        {"device_model_id": "1"},
        {"device_model_id": 1.0},
        {"device_model_id": True},
        {"device_model_id": 0},
        {"device_model_id": 2_147_483_648},
        {"device_model_id": 1, "nickname": "x" * 101},
        {"device_model_id": 1, "nickname": "con\nsalto"},
        {"device_model_id": 1, "nickname": "con\x00nulo"},
        {"device_model_id": 1, "nickname": "con\ttab"},
        {"device_model_id": 1, "nickname": "con\x7fborrar"},
        {"device_model_id": 1, "nickname": "con\x85nl"},
        {"device_model_id": 1, "nickname": "con\u2028linea"},
        {"device_model_id": 1, "nickname": "con\u2029parrafo"},
        {"device_model_id": 1, "nickname": "inv\u202eertido"},
        {"device_model_id": 1, "nickname": 5},
        {"device_model_id": 1, "sorpresa": 1},
    ],
)
def test_un_cuerpo_invalido_es_422(client, cuerpo):
    cabeceras = sesion(client)
    assert client.post(DISPOSITIVOS, json=cuerpo, headers=cabeceras).status_code == 422


def test_el_apodo_de_100_caracteres_cabe_y_el_vacio_se_guarda_como_null(client, modelo):
    cabeceras = sesion(client)

    assert dispositivo(client, cabeceras, modelo.id, nickname="ñ" * 100)["nickname"] == "ñ" * 100
    assert dispositivo(client, cabeceras, modelo.id, nickname="")["nickname"] is None


def test_un_apodo_solo_de_espacios_se_guarda_como_null_y_se_recortan_los_extremos(client, modelo):
    cabeceras = sesion(client)

    assert dispositivo(client, cabeceras, modelo.id, nickname="   ")["nickname"] is None
    assert dispositivo(client, cabeceras, modelo.id, nickname="  La morada ")["nickname"] == "La morada"
    creado = dispositivo(client, cabeceras, modelo.id, nickname="Uno")
    cambiado = client.patch(f"{DISPOSITIVOS}/{creado['id']}", json={"nickname": "  "}, headers=cabeceras)
    assert cambiado.json()["nickname"] is None


# --- PATCH ---------------------------------------------------------------------------------------


def test_patch_cambia_solo_lo_enviado(client, db, modelo):
    cabeceras = sesion(client)
    otro = crear_modelo(db, "Otra", "Consolita")
    creado = dispositivo(client, cabeceras, modelo.id, nickname="La morada")
    ruta = f"{DISPOSITIVOS}/{creado['id']}"

    solo_apodo = client.patch(ruta, json={"nickname": "La verde"}, headers=cabeceras).json()
    assert solo_apodo["nickname"] == "La verde"
    assert solo_apodo["device_model"]["id"] == modelo.id

    solo_modelo = client.patch(ruta, json={"device_model_id": otro.id}, headers=cabeceras).json()
    assert solo_modelo["nickname"] == "La verde"
    assert solo_modelo["device_model"] == {"id": otro.id, "brand": "Otra", "name": "Consolita"}


def test_patch_con_null_borra_el_apodo_y_con_vacio_tambien(client, modelo):
    cabeceras = sesion(client)
    creado = dispositivo(client, cabeceras, modelo.id, nickname="La morada")
    ruta = f"{DISPOSITIVOS}/{creado['id']}"

    assert client.patch(ruta, json={"nickname": None}, headers=cabeceras).json()["nickname"] is None
    client.patch(ruta, json={"nickname": "otra vez"}, headers=cabeceras)
    assert client.patch(ruta, json={"nickname": ""}, headers=cabeceras).json()["nickname"] is None


def test_un_patch_vacio_responde_200_sin_cambios(client, modelo):
    cabeceras = sesion(client)
    creado = dispositivo(client, cabeceras, modelo.id, nickname="La morada")

    respuesta = client.patch(f"{DISPOSITIVOS}/{creado['id']}", json={}, headers=cabeceras)

    assert respuesta.status_code == 200
    assert respuesta.json() == creado


@pytest.mark.parametrize(
    "cuerpo",
    [
        {"device_model_id": None},
        {"device_model_id": "1"},
        {"device_model_id": True},
        {"nickname": "x" * 101},
        {"nickname": "con\nsalto"},
        {"sorpresa": 1},
    ],
)
def test_un_patch_invalido_es_422(client, modelo, cuerpo):
    cabeceras = sesion(client)
    creado = dispositivo(client, cabeceras, modelo.id, nickname="La morada")

    respuesta = client.patch(f"{DISPOSITIVOS}/{creado['id']}", json=cuerpo, headers=cabeceras)

    assert respuesta.status_code == 422
    assert client.get(DISPOSITIVOS, headers=cabeceras).json()["items"] == [creado]


def test_patch_con_un_modelo_que_no_existe_es_400_y_no_cambia_nada(client, modelo):
    cabeceras = sesion(client)
    creado = dispositivo(client, cabeceras, modelo.id, nickname="La morada")

    respuesta = client.patch(
        f"{DISPOSITIVOS}/{creado['id']}",
        json={"nickname": "Nuevo", "device_model_id": modelo.id + 999},
        headers=cabeceras,
    )

    assert respuesta.status_code == 400
    assert client.get(DISPOSITIVOS, headers=cabeceras).json()["items"] == [creado]


# --- Lo ajeno o inexistente es 404 ---------------------------------------------------------------


@pytest.mark.parametrize("metodo", ["PATCH", "DELETE"])
def test_un_dispositivo_ajeno_o_inexistente_es_404(client, modelo, metodo):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    de_ana = dispositivo(client, ana, modelo.id, nickname="De Ana")
    cuerpo = {"nickname": "robado"} if metodo == "PATCH" else None

    ajeno = client.request(metodo, f"{DISPOSITIVOS}/{de_ana['id']}", json=cuerpo, headers=beto)
    inexistente = client.request(metodo, f"{DISPOSITIVOS}/{de_ana['id'] + 99}", json=cuerpo, headers=beto)

    assert ajeno.status_code == inexistente.status_code == 404
    assert ajeno.json() == inexistente.json()
    assert client.get(DISPOSITIVOS, headers=ana).json()["items"] == [de_ana]


@pytest.mark.parametrize("ruta", ["abc", "0", "-1", "2147483648"])
def test_un_id_mal_formado_en_la_url_es_422(client, ruta):
    cabeceras = sesion(client)
    assert client.delete(f"{DISPOSITIVOS}/{ruta}", headers=cabeceras).status_code == 422


# --- DELETE --------------------------------------------------------------------------------------


def test_borrar_responde_204(client, modelo):
    cabeceras = sesion(client)
    creado = dispositivo(client, cabeceras, modelo.id)

    assert client.delete(f"{DISPOSITIVOS}/{creado['id']}", headers=cabeceras).status_code == 204
    assert client.get(DISPOSITIVOS, headers=cabeceras).json()["items"] == []
    assert client.delete(f"{DISPOSITIVOS}/{creado['id']}", headers=cabeceras).status_code == 404


def test_borrar_un_dispositivo_con_configuraciones_es_409_y_no_borra_nada(
    client, db, modelo, registro_de
):
    cabeceras = sesion(client)
    registro = registro_de(cabeceras)
    usado = dispositivo(client, cabeceras, modelo.id)
    libre = dispositivo(client, cabeceras, modelo.id)
    configuracion(client, cabeceras, registro["id"], device_id=usado["id"], performance="perfect")

    respuesta = client.delete(f"{DISPOSITIVOS}/{usado['id']}", headers=cabeceras)

    assert respuesta.status_code == 409
    assert db.scalar(select(func.count()).select_from(Device)) == 2
    assert db.scalar(select(func.count()).select_from(PlaySetup)) == 1
    # El otro dispositivo, sin configuraciones, sí se puede borrar.
    assert client.delete(f"{DISPOSITIVOS}/{libre['id']}", headers=cabeceras).status_code == 204


def test_con_la_configuracion_borrada_el_dispositivo_se_puede_borrar(
    client, modelo, registro_de
):
    cabeceras = sesion(client)
    registro = registro_de(cabeceras)
    creado = dispositivo(client, cabeceras, modelo.id)
    uso = configuracion(client, cabeceras, registro["id"], device_id=creado["id"], performance="issues")

    assert client.delete(f"{DISPOSITIVOS}/{creado['id']}", headers=cabeceras).status_code == 409
    assert client.delete(f"/api/v1/me/setups/{uso['id']}", headers=cabeceras).status_code == 204
    assert client.delete(f"{DISPOSITIVOS}/{creado['id']}", headers=cabeceras).status_code == 204


def test_borrar_un_usuario_borra_sus_dispositivos_y_configuraciones(
    client, db, modelo, registro_de
):
    cabeceras = sesion(client)
    registro = registro_de(cabeceras)
    creado = dispositivo(client, cabeceras, modelo.id)
    configuracion(client, cabeceras, registro["id"], device_id=creado["id"], performance="perfect")

    db.execute(text("DELETE FROM users"))
    db.commit()

    assert db.scalar(select(func.count()).select_from(Device)) == 0
    assert db.scalar(select(func.count()).select_from(PlaySetup)) == 0
