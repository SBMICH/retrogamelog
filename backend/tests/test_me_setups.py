"""Configuraciones de juego: en qué dispositivo y emulador se jugó y cómo corrió (H8)."""

import logging
import traceback
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeout

import pytest
from catalog_fakes import client, crear_consola, crear_juego, sesion, sin_red  # noqa: F401
from devices_fakes import (
    CONFIGURACIONES,
    agregar_configuracion,
    configuracion,
    crear_emulador,
    crear_modelo,
    dispositivo,
)
from fastapi.testclient import TestClient
from registro_fakes import REGISTRO_JUEGOS, agregado, detalle
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.db.session import engine
from app.main import app
from app.models import Performance, PlaySetup, User
from app.services import devices as servicio
from app.services import user_games as games_servicio

MARCA = "COMENTARIO-PRIVADO-5d1e"


@pytest.fixture
def juego(db):
    return crear_juego(db, "Juego de prueba", crear_consola(db, "Consola Uno", external_id="7"))


@pytest.fixture
def modelo(db):
    return crear_modelo(db)


@pytest.fixture
def emulador(db):
    return crear_emulador(db)


@pytest.fixture
def mundo(client, juego, modelo):
    """Un usuario con un juego en su registro y un dispositivo."""
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    aparato = dispositivo(client, cabeceras, modelo.id, nickname="La morada")
    return cabeceras, registro, aparato


def ruta(setup_id) -> str:
    return f"{CONFIGURACIONES}/{setup_id}"


# --- Sesión obligatoria --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "metodo, url",
    [
        ("POST", f"{REGISTRO_JUEGOS}/1/setups"),
        ("PATCH", f"{CONFIGURACIONES}/1"),
        ("DELETE", f"{CONFIGURACIONES}/1"),
    ],
)
def test_todo_exige_sesion(client, metodo, url):
    assert client.request(metodo, url).status_code == 401


# --- Crear ---------------------------------------------------------------------------------------


def test_crear_responde_201_con_dispositivo_y_emulador(client, mundo, emulador, modelo):
    cabeceras, registro, aparato = mundo

    respuesta = agregar_configuracion(
        client,
        cabeceras,
        registro["id"],
        device_id=aparato["id"],
        emulator_id=emulador.id,
        performance="playable",
        comment="Se oye bien",
    )

    assert respuesta.status_code == 201
    cuerpo = respuesta.json()
    assert set(cuerpo) == {
        "id", "device_id", "emulator_id", "device", "emulator", "performance", "comment", "created_at"
    }
    assert cuerpo["device_id"] == aparato["id"]
    assert cuerpo["emulator_id"] == emulador.id
    assert cuerpo["device"] == {
        "id": aparato["id"],
        "nickname": "La morada",
        "device_model": {"id": modelo.id, "brand": "Marca", "name": "Portátil Uno"},
    }
    assert cuerpo["emulator"] == {"id": emulador.id, "name": "Emulador Uno"}
    assert (cuerpo["performance"], cuerpo["comment"]) == ("playable", "Se oye bien")


def test_el_emulador_y_el_comentario_son_opcionales(client, mundo):
    cabeceras, registro, aparato = mundo

    cuerpo = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="perfect"
    )

    assert cuerpo["emulator_id"] is None
    assert cuerpo["emulator"] is None
    assert cuerpo["comment"] is None


def test_un_juego_puede_tener_varias_configuraciones_con_el_mismo_dispositivo(client, mundo):
    cabeceras, registro, aparato = mundo

    uno = configuracion(client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues")
    dos = configuracion(client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues")

    assert uno["id"] != dos["id"]
    configuraciones = detalle(client, cabeceras, registro["id"]).json()["setups"]
    assert [s["id"] for s in configuraciones] == [uno["id"], dos["id"]]


def test_el_detalle_trae_las_configuraciones_ampliadas_por_id(client, mundo, emulador):
    cabeceras, registro, aparato = mundo
    sin_emulador = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="perfect"
    )
    con_emulador = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"],
        emulator_id=emulador.id, performance="unplayable", comment="No arranca",
    )

    detalle_juego = detalle(client, cabeceras, registro["id"]).json()

    assert detalle_juego["setups"] == [sin_emulador, con_emulador]
    assert detalle_juego["setups"][1]["device"]["device_model"]["brand"] == "Marca"
    assert detalle_juego["setups"][1]["emulator"]["name"] == "Emulador Uno"


def test_el_juego_ajeno_o_inexistente_es_404(client, juego, modelo):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    registro_de_ana = agregado(client, ana, juego.id)
    aparato_de_beto = dispositivo(client, beto, modelo.id)

    ajeno = agregar_configuracion(
        client, beto, registro_de_ana["id"], device_id=aparato_de_beto["id"], performance="perfect"
    )
    inexistente = agregar_configuracion(
        client, beto, registro_de_ana["id"] + 99, device_id=aparato_de_beto["id"], performance="perfect"
    )

    assert ajeno.status_code == inexistente.status_code == 404
    assert ajeno.json() == inexistente.json()
    assert detalle(client, ana, registro_de_ana["id"]).json()["setups"] == []


def test_un_dispositivo_ajeno_o_inexistente_es_400_sin_distinguir(client, juego, modelo):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    registro = agregado(client, beto, juego.id)
    aparato_de_ana = dispositivo(client, ana, modelo.id)

    ajeno = agregar_configuracion(
        client, beto, registro["id"], device_id=aparato_de_ana["id"], performance="perfect"
    )
    inexistente = agregar_configuracion(
        client, beto, registro["id"], device_id=aparato_de_ana["id"] + 99, performance="perfect"
    )

    assert ajeno.status_code == inexistente.status_code == 400
    assert ajeno.json() == inexistente.json()
    assert detalle(client, beto, registro["id"]).json()["setups"] == []


def test_un_emulador_que_no_existe_es_400(client, mundo, emulador):
    cabeceras, registro, aparato = mundo

    respuesta = agregar_configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"],
        emulator_id=emulador.id + 99, performance="perfect",
    )

    assert respuesta.status_code == 400
    assert detalle(client, cabeceras, registro["id"]).json()["setups"] == []


@pytest.mark.parametrize(
    "cambios",
    [
        {"performance": "excelente"},
        {"performance": "PERFECT"},
        {"performance": None},
        {"performance": 1},
        {"device_id": None},
        {"device_id": "1"},
        {"device_id": 1.0},
        {"device_id": True},
        {"device_id": 0},
        {"emulator_id": "1"},
        {"emulator_id": 1.0},
        {"emulator_id": True},
        {"emulator_id": 2_147_483_648},
        {"comment": "x" * 5001},
        {"comment": "con\x00nulo"},
        {"comment": 5},
        {"sorpresa": 1},
    ],
)
def test_un_cuerpo_invalido_es_422(client, mundo, cambios):
    cabeceras, registro, aparato = mundo
    cuerpo = {"device_id": aparato["id"], "performance": "perfect", **cambios}

    respuesta = client.post(f"{REGISTRO_JUEGOS}/{registro['id']}/setups", json=cuerpo, headers=cabeceras)

    assert respuesta.status_code == 422
    assert detalle(client, cabeceras, registro["id"]).json()["setups"] == []


@pytest.mark.parametrize("campo_faltante", ["device_id", "performance"])
def test_faltan_los_campos_obligatorios_es_422(client, mundo, campo_faltante):
    cabeceras, registro, aparato = mundo
    cuerpo = {"device_id": aparato["id"], "performance": "perfect"}
    del cuerpo[campo_faltante]

    respuesta = client.post(f"{REGISTRO_JUEGOS}/{registro['id']}/setups", json=cuerpo, headers=cabeceras)

    assert respuesta.status_code == 422


@pytest.mark.parametrize("valor", ["perfect", "playable", "issues", "unplayable"])
def test_los_cuatro_valores_de_rendimiento_se_aceptan(client, mundo, valor):
    cabeceras, registro, aparato = mundo
    cuerpo = configuracion(client, cabeceras, registro["id"], device_id=aparato["id"], performance=valor)
    assert cuerpo["performance"] == valor


def test_el_comentario_de_5000_cabe_y_el_vacio_se_guarda_como_null(client, mundo):
    cabeceras, registro, aparato = mundo
    base = {"device_id": aparato["id"], "performance": "perfect"}

    largo = configuracion(client, cabeceras, registro["id"], comment="ñ" * 5000, **base)
    vacio = configuracion(client, cabeceras, registro["id"], comment="", **base)

    assert len(largo["comment"]) == 5000
    assert vacio["comment"] is None


# --- PATCH ---------------------------------------------------------------------------------------


def test_patch_cambia_solo_lo_enviado(client, db, mundo, emulador, modelo):
    cabeceras, registro, aparato = mundo
    otro = dispositivo(client, cabeceras, modelo.id, nickname="La verde")
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"],
        emulator_id=emulador.id, performance="issues", comment="Se traba",
    )

    solo_rendimiento = client.patch(ruta(creada["id"]), json={"performance": "playable"}, headers=cabeceras)
    assert solo_rendimiento.status_code == 200
    esperado = {**creada, "performance": "playable"}
    assert solo_rendimiento.json() == esperado

    solo_dispositivo = client.patch(ruta(creada["id"]), json={"device_id": otro["id"]}, headers=cabeceras).json()
    assert solo_dispositivo["device_id"] == otro["id"]
    assert solo_dispositivo["device"]["nickname"] == "La verde"
    assert solo_dispositivo["emulator"] == creada["emulator"]
    assert solo_dispositivo["comment"] == "Se traba"

    nuevo_emulador = crear_emulador(db, "Otro emulador")
    cambiado = client.patch(ruta(creada["id"]), json={"emulator_id": nuevo_emulador.id}, headers=cabeceras).json()
    assert cambiado["emulator"] == {"id": nuevo_emulador.id, "name": "Otro emulador"}


def test_patch_con_null_borra_el_emulador_y_el_comentario(client, mundo, emulador):
    cabeceras, registro, aparato = mundo
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"],
        emulator_id=emulador.id, performance="issues", comment="Se traba",
    )

    borrado = client.patch(
        ruta(creada["id"]), json={"emulator_id": None, "comment": None}, headers=cabeceras
    ).json()

    assert borrado["emulator_id"] is None
    assert borrado["emulator"] is None
    assert borrado["comment"] is None
    assert borrado["performance"] == "issues"


def test_un_patch_vacio_responde_200_sin_cambios(client, mundo):
    cabeceras, registro, aparato = mundo
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues", comment="x"
    )

    respuesta = client.patch(ruta(creada["id"]), json={}, headers=cabeceras)

    assert respuesta.status_code == 200
    assert respuesta.json() == creada


@pytest.mark.parametrize(
    "cuerpo",
    [
        {"device_id": None},
        {"performance": None},
        {"performance": "excelente"},
        {"device_id": "1"},
        {"emulator_id": True},
        {"comment": "x" * 5001},
        {"comment": "con\x00nulo"},
        {"sorpresa": 1},
    ],
)
def test_un_patch_invalido_es_422(client, mundo, cuerpo):
    cabeceras, registro, aparato = mundo
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues"
    )

    assert client.patch(ruta(creada["id"]), json=cuerpo, headers=cabeceras).status_code == 422
    assert detalle(client, cabeceras, registro["id"]).json()["setups"] == [creada]


def test_patch_con_comentario_vacio_lo_borra(client, mundo):
    cabeceras, registro, aparato = mundo
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues", comment="x"
    )

    assert client.patch(ruta(creada["id"]), json={"comment": ""}, headers=cabeceras).json()["comment"] is None


def test_patch_con_dispositivo_ajeno_o_emulador_inexistente_es_400_y_no_cambia_nada(
    client, mundo, emulador, modelo
):
    cabeceras, registro, aparato = mundo
    ajeno = dispositivo(client, sesion(client, "beto"), modelo.id)
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues"
    )

    con_ajeno = client.patch(
        ruta(creada["id"]), json={"performance": "perfect", "device_id": ajeno["id"]}, headers=cabeceras
    )
    con_inexistente = client.patch(
        ruta(creada["id"]), json={"device_id": ajeno["id"] + 99}, headers=cabeceras
    )
    sin_emulador = client.patch(
        ruta(creada["id"]), json={"emulator_id": emulador.id + 99}, headers=cabeceras
    )

    assert con_ajeno.status_code == con_inexistente.status_code == 400
    assert con_ajeno.json() == con_inexistente.json()
    assert sin_emulador.status_code == 400
    assert detalle(client, cabeceras, registro["id"]).json()["setups"] == [creada]


@pytest.mark.parametrize("metodo", ["PATCH", "DELETE"])
def test_una_configuracion_ajena_o_inexistente_es_404(client, mundo, metodo):
    cabeceras, registro, aparato = mundo
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues"
    )
    beto = sesion(client, "beto")
    cuerpo = {"performance": "perfect"} if metodo == "PATCH" else None

    ajena = client.request(metodo, ruta(creada["id"]), json=cuerpo, headers=beto)
    inexistente = client.request(metodo, ruta(creada["id"] + 99), json=cuerpo, headers=beto)

    assert ajena.status_code == inexistente.status_code == 404
    assert ajena.json() == inexistente.json()
    assert detalle(client, cabeceras, registro["id"]).json()["setups"] == [creada]


# --- DELETE --------------------------------------------------------------------------------------


def test_borrar_responde_204(client, mundo):
    cabeceras, registro, aparato = mundo
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues"
    )

    assert client.delete(ruta(creada["id"]), headers=cabeceras).status_code == 204
    assert detalle(client, cabeceras, registro["id"]).json()["setups"] == []
    assert client.delete(ruta(creada["id"]), headers=cabeceras).status_code == 404


def test_quitar_un_juego_borra_sus_configuraciones(client, db, mundo):
    cabeceras, registro, aparato = mundo
    configuracion(client, cabeceras, registro["id"], device_id=aparato["id"], performance="perfect")
    configuracion(client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues")

    assert client.delete(f"{REGISTRO_JUEGOS}/{registro['id']}", headers=cabeceras).status_code == 204

    assert db.scalar(select(func.count()).select_from(PlaySetup)) == 0
    # El dispositivo se conserva y ya se puede borrar.
    assert client.delete(f"/api/v1/me/devices/{aparato['id']}", headers=cabeceras).status_code == 204


def test_borrar_un_usuario_borra_sus_configuraciones(client, db, mundo):
    cabeceras, registro, aparato = mundo
    configuracion(client, cabeceras, registro["id"], device_id=aparato["id"], performance="perfect")

    db.execute(text("DELETE FROM users"))
    db.commit()

    assert db.scalar(select(func.count()).select_from(PlaySetup)) == 0


# --- Los comentarios no se filtran ---------------------------------------------------------------


def test_un_422_no_repite_el_comentario_enviado(client, mundo):
    cabeceras, registro, aparato = mundo
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues"
    )
    base = {"device_id": aparato["id"], "performance": "perfect"}
    url = f"{REGISTRO_JUEGOS}/{registro['id']}/setups"

    respuestas = [
        client.post(url, json={**base, "comment": MARCA + "x" * 5000}, headers=cabeceras),
        client.post(url, json={**base, "comment": MARCA + "\x00"}, headers=cabeceras),
        client.post(url, json={**base, "comment": MARCA, "performance": "otro"}, headers=cabeceras),
        client.post(url, json={**base, "comment": MARCA, "sorpresa": MARCA}, headers=cabeceras),
        client.patch(ruta(creada["id"]), json={"comment": MARCA + "x" * 5000}, headers=cabeceras),
        client.patch(ruta(creada["id"]), json={"comment": MARCA, "performance": None}, headers=cabeceras),
        client.patch(
            ruta(creada["id"]),
            content=f'{{"comment": "{MARCA}"',
            headers={**cabeceras, "Content-Type": "application/json"},
        ),
    ]

    for respuesta in respuestas:
        assert respuesta.status_code == 422, respuesta.text
        assert MARCA not in respuesta.text
        assert '"input"' not in respuesta.text


def test_los_comentarios_no_aparecen_en_los_registros(client, mundo, caplog):
    caplog.set_level(logging.DEBUG)
    cabeceras, registro, aparato = mundo

    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="perfect", comment=MARCA
    )
    client.patch(ruta(creada["id"]), json={"comment": MARCA + " cambiado"}, headers=cabeceras)
    client.patch(ruta(creada["id"]), json={"comment": MARCA * 1000}, headers=cabeceras)  # 422
    detalle(client, cabeceras, registro["id"])

    assert MARCA not in caplog.text


def test_los_comentarios_solo_los_ve_su_dueno(client, juego, modelo):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    registro_de_ana = agregado(client, ana, juego.id)
    registro_de_beto = agregado(client, beto, juego.id)
    aparato = dispositivo(client, ana, modelo.id)
    configuracion(
        client, ana, registro_de_ana["id"], device_id=aparato["id"], performance="perfect", comment=MARCA
    )

    assert MARCA not in detalle(client, beto, registro_de_beto["id"]).text
    assert MARCA not in client.get(REGISTRO_JUEGOS, headers=beto).text
    assert MARCA in detalle(client, ana, registro_de_ana["id"]).text


def _estropear_la_insercion(monkeypatch):
    """Hace que la base rechace la fila nueva (performance nula), como lo haría un fallo real."""
    original = servicio.PlaySetup
    monkeypatch.setattr(servicio, "PlaySetup", lambda **campos: original(**{**campos, "performance": None}))


def test_un_error_de_la_base_no_filtra_el_comentario(client, mundo, monkeypatch, caplog):
    """El mensaje de PostgreSQL ("Failing row contains (...)") incluye la fila, comentario incluido."""
    caplog.set_level(logging.DEBUG)
    cabeceras, registro, aparato = mundo
    _estropear_la_insercion(monkeypatch)

    with pytest.raises(Exception) as error:
        agregar_configuracion(
            client, cabeceras, registro["id"], device_id=aparato["id"],
            performance="perfect", comment=MARCA,
        )

    assert MARCA not in repr(error.value) + str(error.value)
    assert MARCA not in "".join(traceback.format_exception(error.value))
    assert MARCA not in caplog.text


def test_un_error_de_la_base_es_un_500_generico_sin_el_comentario(client, mundo, monkeypatch):
    cabeceras, registro, aparato = mundo
    _estropear_la_insercion(monkeypatch)

    with TestClient(app, raise_server_exceptions=False) as sin_relanzar:
        respuesta = agregar_configuracion(
            sin_relanzar, cabeceras, registro["id"], device_id=aparato["id"],
            performance="perfect", comment=MARCA,
        )

    assert respuesta.status_code == 500
    assert respuesta.text == "Internal Server Error"


def test_un_error_de_la_base_no_filtra_el_comentario_al_cambiar(client, mundo, monkeypatch, caplog):
    caplog.set_level(logging.DEBUG)
    cabeceras, registro, aparato = mundo
    creada = configuracion(
        client, cabeceras, registro["id"], device_id=aparato["id"], performance="issues"
    )
    bloqueo = servicio.lock_setup

    def bloquear_y_estropear(*argumentos):
        setup = bloqueo(*argumentos)
        setup.performance = None  # la base lo rechaza al guardar
        return setup

    monkeypatch.setattr(servicio, "lock_setup", bloquear_y_estropear)

    with pytest.raises(Exception) as error:
        client.patch(ruta(creada["id"]), json={"comment": MARCA}, headers=cabeceras)

    assert MARCA not in repr(error.value) + str(error.value)
    assert MARCA not in "".join(traceback.format_exception(error.value))
    assert MARCA not in caplog.text


# --- Borrar un dispositivo y usarlo a la vez -----------------------------------------------------
#
# Lo que impide una configuración sin dispositivo es la clave foránea diferida; los bloqueos de fila
# hacen que la API responda 409 o 400 (y no un 500 al confirmar). Se prueba de forma determinista:
# una sesión retiene el bloqueo, otra petición debe esperar y, al confirmar, responde lo esperado.

ESPERA = 0.5


def _usuario_id(db) -> int:
    return db.scalar(select(User.id))


def test_borrar_un_dispositivo_espera_a_quien_lo_esta_usando_y_responde_409(
    client, db, mundo
):
    cabeceras, registro, aparato = mundo
    # La sesión va en el with interior: se cierra (y suelta el bloqueo) antes de esperar al hilo.
    with ThreadPoolExecutor(max_workers=1) as pool, Session(engine) as retiene:
        juego_bloqueado = games_servicio.lock_user_game_shared(retiene, _usuario_id(db), registro["id"])
        servicio.add_setup(
            retiene, _usuario_id(db), juego_bloqueado, aparato["id"], Performance.perfect, None, None
        )  # sin confirmar: retiene el FOR KEY SHARE del dispositivo

        def borrar():
            with TestClient(app) as propio:
                return propio.delete(f"/api/v1/me/devices/{aparato['id']}", headers=cabeceras)

        peticion = pool.submit(borrar)
        with pytest.raises(FuturesTimeout):
            peticion.result(timeout=ESPERA)  # sigue esperando el bloqueo
        retiene.commit()
        assert peticion.result(timeout=10).status_code == 409

    assert db.scalar(select(func.count()).select_from(PlaySetup)) == 1


def test_usar_un_dispositivo_espera_a_su_borrado_y_responde_400(client, db, mundo):
    cabeceras, registro, aparato = mundo
    # La sesión va en el with interior: se cierra (y suelta el bloqueo) antes de esperar al hilo.
    with ThreadPoolExecutor(max_workers=1) as pool, Session(engine) as retiene:
        dispositivo_bloqueado = servicio.lock_device(retiene, _usuario_id(db), aparato["id"])
        assert dispositivo_bloqueado is not None  # FOR UPDATE retenido

        def crear():
            with TestClient(app) as propio:
                return agregar_configuracion(
                    propio, cabeceras, registro["id"],
                    device_id=aparato["id"], performance="perfect",
                )

        peticion = pool.submit(crear)
        with pytest.raises(FuturesTimeout):
            peticion.result(timeout=ESPERA)  # sigue esperando el bloqueo
        servicio.delete_device(retiene, dispositivo_bloqueado)
        retiene.commit()
        assert peticion.result(timeout=10).status_code == 400

    assert db.scalar(select(func.count()).select_from(PlaySetup)) == 0


def test_cambiar_el_apodo_no_hace_esperar_a_quien_crea_una_configuracion(client, db, mundo):
    """El PATCH del dispositivo usa FOR NO KEY UPDATE, que no choca con FOR KEY SHARE."""
    cabeceras, registro, aparato = mundo
    # La sesión va en el with interior: se cierra (y suelta el bloqueo) antes de esperar al hilo.
    with ThreadPoolExecutor(max_workers=1) as pool, Session(engine) as retiene:
        servicio.lock_device(retiene, _usuario_id(db), aparato["id"], deleting=False)

        def crear():
            with TestClient(app) as propio:
                return agregar_configuracion(
                    propio, cabeceras, registro["id"],
                    device_id=aparato["id"], performance="perfect",
                )

        assert pool.submit(crear).result(timeout=ESPERA * 10).status_code == 201
        retiene.rollback()
