"""Mi registro de juegos: agregar, listar, ver, cambiar y quitar (H4, H5, H7)."""

import logging
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.db.session import engine
from app.main import app
from app.models import (
    Device,
    DeviceModel,
    GameStatus,
    LogEntry,
    PlaySetup,
    UserGame,
)
from app.services import user_games as servicio
from catalog_fakes import client, crear_consola, crear_juego, sesion, sin_red  # noqa: F401
from registro_fakes import (
    REGISTRO_JUEGOS,
    a_la_vez,
    agregado,
    agregar,
    borrar_tras_el_commit,  # noqa: F401  (fixture)
    cambiar,
    detalle,
    entradas,
)

HOY = date(2026, 6, 15)


@pytest.fixture
def consola(db):
    return crear_consola(db, "Consola Uno", external_id="7")


@pytest.fixture
def juego(db, consola):
    return crear_juego(db, "Juego de prueba", consola)


@pytest.fixture
def hoy_fijo(monkeypatch):
    """Fija "hoy" del servidor para probar el límite de fechas sin depender del reloj."""
    monkeypatch.setattr(servicio, "utc_today", lambda: HOY)
    return HOY


# --- Sesión obligatoria --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "metodo, ruta",
    [
        ("GET", REGISTRO_JUEGOS),
        ("POST", REGISTRO_JUEGOS),
        ("GET", f"{REGISTRO_JUEGOS}/1"),
        ("PATCH", f"{REGISTRO_JUEGOS}/1"),
        ("DELETE", f"{REGISTRO_JUEGOS}/1"),
    ],
)
def test_todo_exige_sesion(client, metodo, ruta):
    respuesta = client.request(metodo, ruta, json={} if metodo in ("POST", "PATCH") else None)
    assert respuesta.status_code == 401
    assert client.request(
        metodo, ruta, headers={"Authorization": "Bearer inventado"}
    ).status_code == 401


# --- Agregar -------------------------------------------------------------------------------------


def test_agregar_devuelve_201_con_el_detalle(client, juego):
    cabeceras = sesion(client)

    respuesta = agregar(
        client, cabeceras, juego.id, "playing", status_date="2024-03-02",
        rating=7, notes="Muy bueno", priority=2,
    )

    assert respuesta.status_code == 201
    cuerpo = respuesta.json()
    assert cuerpo["status"] == "playing"
    assert (cuerpo["rating"], cuerpo["notes"], cuerpo["priority"]) == (7, "Muy bueno", 2)
    assert cuerpo["has_notes"] is True
    assert cuerpo["game"]["id"] == juego.id
    assert cuerpo["game"]["title"] == "Juego de prueba"
    assert cuerpo["game"]["platform"]["name"] == "Consola Uno"
    assert cuerpo["setups"] == []
    assert [(e["kind"], e["entry_date"]) for e in cuerpo["log"]] == [("started", "2024-03-02")]
    assert set(cuerpo) == {
        "id", "game", "status", "rating", "priority", "has_notes", "created_at", "updated_at",
        "notes", "log", "setups",
    }


def test_agregar_a_pendientes_no_crea_historial_y_sin_extras_queda_vacio(client, juego):
    registro = agregado(client, sesion(client), juego.id, "backlog")

    assert registro["log"] == []
    assert (registro["rating"], registro["notes"], registro["priority"]) == (None, None, None)
    assert registro["has_notes"] is False


def test_agregar_un_juego_que_no_existe_es_404(client):
    respuesta = agregar(client, sesion(client), 999999)
    assert respuesta.status_code == 404


def test_agregar_el_mismo_juego_dos_veces_es_409(client, juego, db):
    cabeceras = sesion(client)
    primero = agregado(client, cabeceras, juego.id, "playing")

    segundo = agregar(client, cabeceras, juego.id, "completed")

    assert segundo.status_code == 409
    # El registro original no cambió y no se creó nada más.
    assert detalle(client, cabeceras, primero["id"]).json()["status"] == "playing"
    assert db.scalar(select(func.count()).select_from(UserGame)) == 1
    assert db.scalar(select(func.count()).select_from(LogEntry)) == 1


def test_dos_usuarios_pueden_tener_el_mismo_juego(client, juego):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    assert agregar(client, ana, juego.id).status_code == 201
    assert agregar(client, beto, juego.id).status_code == 201


def test_peticiones_simultaneas_para_agregar_dan_un_201_y_el_resto_409(client, juego, db):
    cabeceras = sesion(client)
    juego_id = juego.id

    respuestas = a_la_vez([lambda c: agregar(c, cabeceras, juego_id, "playing")] * 6)

    codigos = sorted(r.status_code for r in respuestas)
    assert codigos == [201, 409, 409, 409, 409, 409]
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(UserGame)) == 1
    assert db.scalar(select(func.count()).select_from(LogEntry)) == 1


# --- Validaciones (422) --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "campos",
    [
        {"rating": 0},
        {"rating": 11},
        {"rating": -1},
        {"rating": 5.5},
        {"rating": "5"},
        {"rating": True},
        {"priority": 0},
        {"priority": 4},
        {"priority": 1.5},
        {"notes": "x" * 5001},
        {"notes": "con nulo \x00 dentro"},
        {"notes": 123},
        {"status_date": "no es fecha"},
        {"sorpresa": 1},
    ],
)
def test_datos_invalidos_al_agregar_son_422(client, juego, db, campos):
    respuesta = agregar(client, sesion(client), juego.id, **campos)

    assert respuesta.status_code == 422
    assert db.scalar(select(func.count()).select_from(UserGame)) == 0


@pytest.mark.parametrize("juego_id", [0, -3, 2**31, "1", 1.5, None])
def test_game_id_invalido_es_422(client, juego_id):
    respuesta = client.post(
        REGISTRO_JUEGOS,
        json={"game_id": juego_id, "status": "backlog"},
        headers=sesion(client),
    )
    assert respuesta.status_code == 422


def test_faltan_campos_obligatorios(client, juego):
    cabeceras = sesion(client)
    assert client.post(REGISTRO_JUEGOS, json={"status": "backlog"}, headers=cabeceras).status_code == 422
    assert client.post(REGISTRO_JUEGOS, json={"game_id": juego.id}, headers=cabeceras).status_code == 422


def test_rating_y_prioridad_en_los_extremos_son_validos(client, juego, consola, db):
    cabeceras = sesion(client)
    otro = crear_juego(db, "Otro", consola)
    assert agregar(client, cabeceras, juego.id, rating=1, priority=1).status_code == 201
    assert agregar(client, cabeceras, otro.id, rating=10, priority=3).status_code == 201


def test_la_nota_de_5000_caracteres_cabe_y_la_de_5001_no(client, juego, db):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, notes="ñ" * 5000)
    assert len(detalle(client, cabeceras, registro["id"]).json()["notes"]) == 5000

    respuesta = cambiar(client, cabeceras, registro["id"], notes="ñ" * 5001)

    assert respuesta.status_code == 422
    assert len(detalle(client, cabeceras, registro["id"]).json()["notes"]) == 5000


# --- Regla de fechas -----------------------------------------------------------------------------


def test_la_fecha_pasada_se_acepta_y_hasta_manana_incluido(client, juego, consola, db, hoy_fijo):
    cabeceras = sesion(client)
    otro = crear_juego(db, "Otro", consola)
    tercero = crear_juego(db, "Tercero", consola)

    pasada = agregar(client, cabeceras, juego.id, "playing", status_date="1985-01-01")
    hoy = agregar(client, cabeceras, otro.id, "playing", status_date="2026-06-15")
    manana = agregar(client, cabeceras, tercero.id, "playing", status_date="2026-06-16")

    assert [pasada.status_code, hoy.status_code, manana.status_code] == [201, 201, 201]


def test_mas_de_un_dia_en_el_futuro_es_422_al_agregar(client, juego, db, hoy_fijo):
    respuesta = agregar(client, sesion(client), juego.id, "playing", status_date="2026-06-17")

    assert respuesta.status_code == 422
    assert db.scalar(select(func.count()).select_from(UserGame)) == 0


def test_mas_de_un_dia_en_el_futuro_es_422_al_cambiar_el_estado(client, juego, hoy_fijo):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "backlog")

    assert cambiar(client, cabeceras, registro["id"], status="playing",
                   status_date="2026-06-17").status_code == 422
    assert cambiar(client, cabeceras, registro["id"], status="playing",
                   status_date="2026-06-16").status_code == 200
    # El 422 no cambió nada.
    assert entradas(client, cabeceras, registro["id"]) == [("started", "2026-06-16")]


def test_sin_fecha_se_usa_la_de_hoy_del_servidor(client, juego, hoy_fijo):
    registro = agregado(client, sesion(client), juego.id, "completed")
    assert [e["entry_date"] for e in registro["log"]] == ["2026-06-15"]


def test_el_limite_sigue_al_reloj_real(client, juego):
    cabeceras = sesion(client)
    hoy = datetime.now(timezone.utc).date()
    registro = agregado(client, cabeceras, juego.id, "backlog")

    ok = cambiar(client, cabeceras, registro["id"], status="playing",
                 status_date=(hoy + timedelta(days=1)).isoformat())
    mal = cambiar(client, cabeceras, registro["id"], status="completed",
                  status_date=(hoy + timedelta(days=3)).isoformat())

    assert (ok.status_code, mal.status_code) == (200, 422)


# --- Listado -------------------------------------------------------------------------------------


@pytest.fixture
def cinco(client, db, consola):
    """Cinco juegos de Ana, agregados en este orden, con calificaciones y prioridades variadas."""
    cabeceras = sesion(client)
    otra_consola = crear_consola(db, "Consola Dos", external_id="8")
    datos = [
        # titulo, consola, estado, rating, prioridad
        ("Alfa", consola, "completed", 8, None),
        ("Beta", consola, "backlog", None, 1),
        ("Gamma", otra_consola, "playing", 10, 3),
        ("Delta", otra_consola, "backlog", None, None),
        ("Epsilon", consola, "dropped", 8, 2),
    ]
    registros = []
    for titulo, donde, estado, rating, prioridad in datos:
        juego = crear_juego(db, titulo, donde)
        registros.append(
            agregado(client, cabeceras, juego.id, estado, rating=rating, priority=prioridad)
        )
    return cabeceras, registros, {"uno": consola, "dos": otra_consola}


def titulos(client, cabeceras, **params):
    respuesta = client.get(REGISTRO_JUEGOS, params=params, headers=cabeceras)
    assert respuesta.status_code == 200, respuesta.text
    return [item["game"]["title"] for item in respuesta.json()["items"]]


def test_listado_con_paginacion_y_forma(client, cinco):
    cabeceras, registros, _ = cinco

    cuerpo = client.get(REGISTRO_JUEGOS, params={"size": 2, "page": 2}, headers=cabeceras).json()

    assert (cuerpo["total"], cuerpo["page"], cuerpo["size"]) == (5, 2, 2)
    assert len(cuerpo["items"]) == 2
    item = cuerpo["items"][0]
    assert set(item) == {
        "id", "game", "status", "rating", "priority", "has_notes", "created_at", "updated_at",
    }
    assert "notes" not in item
    assert set(item["game"]) == {"id", "title", "platform", "release_year", "icon_url"}
    assert client.get(REGISTRO_JUEGOS, params={"size": 101}, headers=cabeceras).status_code == 422


def test_listado_filtra_por_estado_y_por_consola(client, cinco):
    cabeceras, _, consolas = cinco

    assert sorted(titulos(client, cabeceras, status="backlog")) == ["Beta", "Delta"]
    assert titulos(client, cabeceras, status="playing") == ["Gamma"]
    assert sorted(titulos(client, cabeceras, platform_id=consolas["dos"].id)) == ["Delta", "Gamma"]
    assert titulos(client, cabeceras, platform_id=consolas["dos"].id, status="backlog") == ["Delta"]
    assert titulos(client, cabeceras, platform_id=999999) == []
    assert client.get(REGISTRO_JUEGOS, params={"status": "otro"}, headers=cabeceras).status_code == 422
    assert client.get(REGISTRO_JUEGOS, params={"platform_id": 0}, headers=cabeceras).status_code == 422


def test_orden_por_titulo_de_la_a_a_la_z(client, cinco):
    cabeceras, _, _ = cinco
    assert titulos(client, cabeceras, sort="title") == ["Alfa", "Beta", "Delta", "Epsilon", "Gamma"]


def test_orden_por_calificacion_la_mas_alta_primero_y_los_vacios_al_final(client, cinco):
    cabeceras, _, _ = cinco
    # 10; luego los dos 8 por ID (Alfa antes que Epsilon); luego sin calificar por ID (Beta, Delta).
    assert titulos(client, cabeceras, sort="rating") == ["Gamma", "Alfa", "Epsilon", "Beta", "Delta"]


def test_orden_por_prioridad_la_alta_primero_y_los_vacios_al_final(client, cinco):
    cabeceras, _, _ = cinco
    # 1, 2, 3; luego sin prioridad por ID (Alfa, Delta).
    assert titulos(client, cabeceras, sort="priority") == ["Beta", "Epsilon", "Gamma", "Alfa", "Delta"]


def test_orden_por_ultimo_tocado_y_orden_por_defecto(client, cinco):
    cabeceras, registros, _ = cinco
    # Agregados: Alfa, Beta, Gamma, Delta, Epsilon -> el último agregado va primero.
    assert titulos(client, cabeceras) == ["Epsilon", "Delta", "Gamma", "Beta", "Alfa"]

    cambiar(client, cabeceras, registros[1]["id"], rating=5)  # toca a Beta
    cambiar(client, cabeceras, registros[0]["id"], notes="algo")  # toca a Alfa

    assert titulos(client, cabeceras, sort="updated") == [
        "Alfa", "Beta", "Epsilon", "Delta", "Gamma",
    ]
    assert titulos(client, cabeceras) == titulos(client, cabeceras, sort="updated")


def test_un_orden_desconocido_es_422(client, cinco):
    cabeceras, _, _ = cinco
    assert client.get(REGISTRO_JUEGOS, params={"sort": "azar"}, headers=cabeceras).status_code == 422


@pytest.mark.parametrize("orden", ["updated", "title", "rating", "priority"])
def test_las_paginas_no_repiten_ni_se_saltan_juegos(client, cinco, orden):
    cabeceras, registros, _ = cinco
    completo = [
        i["id"]
        for i in client.get(
            REGISTRO_JUEGOS, params={"sort": orden, "size": 100}, headers=cabeceras
        ).json()["items"]
    ]

    por_paginas = []
    for pagina in (1, 2, 3):
        cuerpo = client.get(
            REGISTRO_JUEGOS, params={"sort": orden, "size": 2, "page": pagina}, headers=cabeceras
        ).json()
        por_paginas += [i["id"] for i in cuerpo["items"]]

    assert por_paginas == completo
    assert sorted(completo) == sorted(r["id"] for r in registros)


def test_el_listado_solo_muestra_lo_mio(client, cinco, db, consola):
    cabeceras, _, _ = cinco
    beto = sesion(client, "beto")
    ajeno = crear_juego(db, "Solo de Beto", consola)
    agregado(client, beto, ajeno.id, "playing")

    assert "Solo de Beto" not in titulos(client, cabeceras, size=100)
    assert titulos(client, beto) == ["Solo de Beto"]
    cuerpo = client.get(REGISTRO_JUEGOS, headers=beto).json()
    assert cuerpo["total"] == 1


def test_el_listado_indica_si_hay_nota_pero_no_la_incluye(client, juego, consola, db):
    cabeceras = sesion(client)
    otro = crear_juego(db, "Otro", consola)
    agregado(client, cabeceras, juego.id, notes="SECRETA")
    agregado(client, cabeceras, otro.id)

    respuesta = client.get(REGISTRO_JUEGOS, headers=cabeceras)

    assert "SECRETA" not in respuesta.text
    assert {i["game"]["title"]: i["has_notes"] for i in respuesta.json()["items"]} == {
        "Juego de prueba": True,
        "Otro": False,
    }


# --- Detalle -------------------------------------------------------------------------------------


def test_detalle_con_historial_y_configuraciones(client, juego, db):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "playing", status_date="2020-01-01")
    cambiar(client, cabeceras, registro["id"], status="completed", status_date="2020-02-02")
    modelo = DeviceModel(brand="Marca", name="Modelo")
    db.add(modelo)
    db.flush()
    usuario_id = db.scalar(select(UserGame.user_id))
    dispositivo = Device(user_id=usuario_id, device_model_id=modelo.id)
    db.add(dispositivo)
    db.flush()
    db.add(PlaySetup(user_game_id=registro["id"], device_id=dispositivo.id, performance="perfect",
                     comment="Fluido"))
    db.commit()

    cuerpo = detalle(client, cabeceras, registro["id"]).json()

    assert [(e["kind"], e["entry_date"]) for e in cuerpo["log"]] == [
        ("completed", "2020-02-02"),
        ("started", "2020-01-01"),
    ]
    assert set(cuerpo["log"][0]) == {"id", "kind", "entry_date", "note", "created_at"}
    assert len(cuerpo["setups"]) == 1
    assert cuerpo["setups"][0]["performance"] == "perfect"
    assert cuerpo["setups"][0]["comment"] == "Fluido"


def test_detalle_inexistente_es_404_y_un_id_absurdo_es_422(client):
    cabeceras = sesion(client)
    assert detalle(client, cabeceras, 999999).status_code == 404
    assert detalle(client, cabeceras, 0).status_code == 422
    assert detalle(client, cabeceras, 2**31).status_code == 422


# --- Cambiar (PATCH) -----------------------------------------------------------------------------


def test_patch_cambia_solo_los_campos_enviados(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "playing", rating=6, notes="nota", priority=2)

    cuerpo = cambiar(client, cabeceras, registro["id"], rating=9).json()

    assert (cuerpo["status"], cuerpo["rating"], cuerpo["notes"], cuerpo["priority"]) == (
        "playing", 9, "nota", 2,
    )


def test_patch_con_null_borra_calificacion_nota_y_prioridad(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "backlog", rating=6, notes="nota", priority=2)

    cuerpo = cambiar(client, cabeceras, registro["id"], rating=None, notes=None, priority=None).json()

    assert (cuerpo["status"], cuerpo["rating"], cuerpo["notes"], cuerpo["priority"]) == (
        "backlog", None, None, None,
    )
    assert cuerpo["has_notes"] is False


def test_patch_vacio_no_cambia_nada(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "playing", rating=6, notes="nota", priority=2)

    respuesta = cambiar(client, cabeceras, registro["id"])

    assert respuesta.status_code == 200
    assert respuesta.json() == detalle(client, cabeceras, registro["id"]).json()
    assert respuesta.json()["updated_at"] == registro["updated_at"]


def test_cambiar_calificacion_nota_o_prioridad_no_crea_historial(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "playing", status_date="2020-01-01")
    antes = entradas(client, cabeceras, registro["id"])

    cambiar(client, cabeceras, registro["id"], rating=3)
    cambiar(client, cabeceras, registro["id"], notes="una nota")
    cambiar(client, cabeceras, registro["id"], priority=1)
    cambiar(client, cabeceras, registro["id"], rating=None, notes=None, priority=None)

    assert entradas(client, cabeceras, registro["id"]) == antes


def test_la_prioridad_se_conserva_al_cambiar_de_estado(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "backlog", priority=1, rating=4)

    cuerpo = cambiar(client, cabeceras, registro["id"], status="playing").json()

    assert (cuerpo["status"], cuerpo["priority"], cuerpo["rating"]) == ("playing", 1, 4)


def test_cambiar_estado_y_otros_campos_a_la_vez(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "playing", status_date="2020-01-01")

    cuerpo = cambiar(client, cabeceras, registro["id"], status="completed", status_date="2022-02-02",
                     rating=10, notes="Terminado").json()

    assert (cuerpo["status"], cuerpo["rating"], cuerpo["notes"]) == ("completed", 10, "Terminado")
    assert [(e["kind"], e["entry_date"]) for e in cuerpo["log"]][0] == ("completed", "2022-02-02")


@pytest.mark.parametrize(
    "campos",
    [
        {"rating": 0},
        {"rating": 11},
        {"priority": 0},
        {"priority": 4},
        {"notes": "x" * 5001},
        {"notes": "nulo \x00"},
        {"status": None},
        {"status": "otro"},
        {"status_date": "2024-01-01"},  # sin status
        {"status": "playing", "status_date": "nunca"},
        {"id": 5},
        {"game_id": 5},
        {"user_id": 5},
    ],
)
def test_patch_con_datos_invalidos_es_422_y_no_cambia_nada(client, juego, campos):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "backlog", rating=5, notes="nota")

    respuesta = cambiar(client, cabeceras, registro["id"], **campos)

    assert respuesta.status_code == 422
    assert detalle(client, cabeceras, registro["id"]).json() == registro


def test_patch_de_algo_que_no_existe_es_404(client):
    assert cambiar(client, sesion(client), 999999, rating=5).status_code == 404


def test_cambios_de_estado_simultaneos_no_duplican_entradas(client, juego, db):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "backlog")
    registro_id = registro["id"]

    respuestas = a_la_vez(
        [lambda c: cambiar(c, cabeceras, registro_id, status="playing", status_date="2024-01-01")] * 8
    )

    assert [r.status_code for r in respuestas] == [200] * 8
    db.expire_all()
    tipos = db.scalars(select(LogEntry.kind).where(LogEntry.user_game_id == registro_id)).all()
    assert [t.value for t in tipos] == ["started"]


def test_un_cambio_que_espera_el_bloqueo_ve_el_estado_ya_cambiado(client, juego, db):
    """Otra transacción tiene la fila bloqueada y deja el juego en `playing` antes de soltarla."""
    cabeceras = sesion(client)
    registro_id = agregado(client, cabeceras, juego.id, "backlog")["id"]

    with Session(engine) as otra:
        otra.execute(select(UserGame).where(UserGame.id == registro_id).with_for_update())
        with ThreadPoolExecutor(max_workers=1) as pool:
            pendiente = pool.submit(
                lambda: a_la_vez([lambda c: cambiar(c, cabeceras, registro_id, status="playing")])[0]
            )
            time.sleep(1.0)  # la petición ya está esperando el bloqueo
            assert not pendiente.done()
            otra.execute(
                update(UserGame).where(UserGame.id == registro_id).values(status=GameStatus.playing)
            )
            otra.commit()
            respuesta = pendiente.result(timeout=15)

    assert respuesta.status_code == 200
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(LogEntry)) == 0


# --- Quitar (DELETE) -----------------------------------------------------------------------------


def test_quitar_borra_el_juego_su_historial_y_sus_configuraciones(client, juego, consola, db):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "playing")
    otro_juego = crear_juego(db, "Otro", consola)
    se_queda = agregado(client, cabeceras, otro_juego.id, "playing")
    modelo = DeviceModel(brand="Marca", name="Modelo")
    db.add(modelo)
    db.flush()
    dispositivo = Device(user_id=db.scalar(select(UserGame.user_id)), device_model_id=modelo.id)
    db.add(dispositivo)
    db.flush()
    for registro_id in (registro["id"], se_queda["id"]):
        db.add(PlaySetup(user_game_id=registro_id, device_id=dispositivo.id, performance="playable"))
    db.commit()

    respuesta = client.delete(f"{REGISTRO_JUEGOS}/{registro['id']}", headers=cabeceras)

    assert respuesta.status_code == 204
    assert respuesta.content == b""
    db.expire_all()
    assert detalle(client, cabeceras, registro["id"]).status_code == 404
    assert db.scalars(select(LogEntry.user_game_id)).all() == [se_queda["id"]]
    assert db.scalars(select(PlaySetup.user_game_id)).all() == [se_queda["id"]]
    assert db.get(Device, dispositivo.id) is not None  # el dispositivo no se borra


def test_quitar_dos_veces_o_algo_inexistente_es_404(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)

    assert client.delete(f"{REGISTRO_JUEGOS}/{registro['id']}", headers=cabeceras).status_code == 204
    assert client.delete(f"{REGISTRO_JUEGOS}/{registro['id']}", headers=cabeceras).status_code == 404


def test_tras_quitar_se_puede_volver_a_agregar(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    client.delete(f"{REGISTRO_JUEGOS}/{registro['id']}", headers=cabeceras)

    assert agregar(client, cabeceras, juego.id).status_code == 201


# --- Lo ajeno es 404 -----------------------------------------------------------------------------


def test_un_usuario_no_ve_ni_toca_el_registro_de_otro(client, juego, db):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    de_ana = agregado(client, ana, juego.id, "playing", rating=8, notes="privada de Ana", priority=2)
    ruta = f"{REGISTRO_JUEGOS}/{de_ana['id']}"

    leer = client.get(ruta, headers=beto)
    editar = client.patch(ruta, json={"status": "completed", "rating": 1, "notes": None}, headers=beto)
    borrar = client.delete(ruta, headers=beto)

    assert (leer.status_code, editar.status_code, borrar.status_code) == (404, 404, 404)
    assert "privada de Ana" not in leer.text + editar.text + borrar.text
    # Todo sigue igual para Ana.
    assert detalle(client, ana, de_ana["id"]).json() == de_ana
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(LogEntry)) == 1


def test_el_404_de_lo_ajeno_es_igual_al_de_lo_que_no_existe(client, juego):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    de_ana = agregado(client, ana, juego.id)

    ajeno = client.get(f"{REGISTRO_JUEGOS}/{de_ana['id']}", headers=beto)
    inexistente = client.get(f"{REGISTRO_JUEGOS}/999999", headers=beto)

    assert ajeno.status_code == inexistente.status_code == 404
    assert ajeno.json() == inexistente.json()


# --- Las notas no se filtran ---------------------------------------------------------------------

MARCA = "NOTA-PRIVADA-9f3a"


def test_un_422_no_repite_la_nota_enviada(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)

    demasiado_larga = MARCA + "x" * 5000
    respuestas = [
        agregar(client, cabeceras, juego.id, notes=demasiado_larga),
        agregar(client, cabeceras, juego.id, notes=demasiado_larga, rating=99),
        cambiar(client, cabeceras, registro["id"], notes=demasiado_larga),
        cambiar(client, cabeceras, registro["id"], notes=MARCA, rating="no"),
        cambiar(client, cabeceras, registro["id"], notes=MARCA, status="otro"),
        cambiar(client, cabeceras, registro["id"], notes=MARCA, sorpresa=MARCA),
        cambiar(client, cabeceras, registro["id"], notes=MARCA + "\x00"),
        client.patch(f"{REGISTRO_JUEGOS}/{registro['id']}", content=f'{{"notes": "{MARCA}"',
                     headers={**cabeceras, "Content-Type": "application/json"}),
    ]

    for respuesta in respuestas:
        assert respuesta.status_code == 422, respuesta.text
        assert MARCA not in respuesta.text
        assert '"input"' not in respuesta.text  # la clave que FastAPI usa para repetir lo enviado


def test_las_notas_no_aparecen_en_los_registros(client, juego, caplog):
    caplog.set_level(logging.DEBUG)
    cabeceras = sesion(client)

    registro = agregado(client, cabeceras, juego.id, notes=MARCA)
    cambiar(client, cabeceras, registro["id"], notes=MARCA + " cambiada")
    cambiar(client, cabeceras, registro["id"], notes=MARCA * 1000)  # demasiado larga: 422
    detalle(client, cabeceras, registro["id"])
    client.get(REGISTRO_JUEGOS, headers=cabeceras)

    assert MARCA not in caplog.text


def test_las_notas_solo_las_ve_su_dueno(client, juego):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    de_ana = agregado(client, ana, juego.id, notes=MARCA)
    agregado(client, beto, juego.id)

    assert MARCA not in client.get(REGISTRO_JUEGOS, headers=beto).text
    assert MARCA not in client.get("/api/v1/me/log", headers=beto).text
    assert MARCA in client.get(f"{REGISTRO_JUEGOS}/{de_ana['id']}", headers=ana).text


def test_un_error_de_la_base_no_filtra_la_nota_al_agregar(client, juego, monkeypatch, caplog):
    """Una escritura rechazada por la base no debe dejar la nota en la excepción ni en los registros.

    El mensaje de PostgreSQL ("Failing row contains (...)") incluye la fila rechazada, nota incluida.
    """
    caplog.set_level(logging.DEBUG)
    cabeceras = sesion(client)
    # Fuerza una violación de la restricción de calificación (1 a 10) al insertar.
    original = servicio.UserGame
    monkeypatch.setattr(servicio, "UserGame", lambda **campos: original(**{**campos, "rating": 99}))

    with pytest.raises(Exception) as error:
        agregar(client, cabeceras, juego.id, notes=MARCA)

    assert MARCA not in repr(error.value) + str(error.value)
    assert MARCA not in "".join(traceback.format_exception(error.value))
    assert MARCA not in caplog.text


def test_un_error_de_la_base_es_un_500_generico_sin_la_nota(client, juego, monkeypatch):
    """Lo que ve el cliente cuando salta StorageError."""
    cabeceras = sesion(client)
    original = servicio.UserGame
    monkeypatch.setattr(servicio, "UserGame", lambda **campos: original(**{**campos, "rating": 99}))

    with TestClient(app, raise_server_exceptions=False) as sin_relanzar:
        respuesta = agregar(sin_relanzar, cabeceras, juego.id, notes=MARCA)

    assert respuesta.status_code == 500
    assert respuesta.text == "Internal Server Error"
    assert MARCA not in respuesta.text


def test_un_error_de_la_base_no_filtra_la_nota_al_cambiar(client, juego, monkeypatch, caplog):
    caplog.set_level(logging.DEBUG)
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    bloqueo = servicio.lock_user_game

    def bloquear_y_estropear(*argumentos):
        user_game = bloqueo(*argumentos)
        user_game.rating = 99  # viola la restricción de calificación al guardar
        return user_game

    monkeypatch.setattr(servicio, "lock_user_game", bloquear_y_estropear)

    with pytest.raises(Exception) as error:
        cambiar(client, cabeceras, registro["id"], notes=MARCA)

    assert MARCA not in repr(error.value) + str(error.value)
    assert MARCA not in "".join(traceback.format_exception(error.value))
    assert MARCA not in caplog.text


# --- Respuesta armada antes del commit -----------------------------------------------------------


def test_agregar_responde_201_aunque_borren_el_juego_justo_despues_del_commit(
    client, juego, borrar_tras_el_commit
):
    cabeceras = sesion(client)
    borrar_tras_el_commit()

    respuesta = agregar(client, cabeceras, juego.id, "playing", status_date="2024-03-02")

    assert respuesta.status_code == 201
    assert respuesta.json()["log"][0]["kind"] == "started"


def test_cambiar_responde_200_aunque_borren_el_juego_justo_despues_del_commit(
    client, juego, borrar_tras_el_commit
):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "backlog")
    borrar_tras_el_commit()

    respuesta = cambiar(client, cabeceras, registro["id"], status="playing", rating=6)

    assert respuesta.status_code == 200
    assert respuesta.json()["rating"] == 6


# --- Fechas estrictas, status_date null y notas vacías --------------------------------------------

FECHAS_LAXAS = [0, 1704067200, 20240302, "2020-01-01T00:00:00", "2020-01-01 ", "20200101", True, [], {}]


@pytest.mark.parametrize("fecha", FECHAS_LAXAS)
def test_solo_se_acepta_la_fecha_aaaa_mm_dd_al_agregar(client, juego, db, fecha):
    respuesta = agregar(client, sesion(client), juego.id, "playing", status_date=fecha)

    assert respuesta.status_code == 422
    assert db.scalar(select(func.count()).select_from(UserGame)) == 0


@pytest.mark.parametrize("fecha", FECHAS_LAXAS)
def test_solo_se_acepta_la_fecha_aaaa_mm_dd_al_cambiar(client, juego, fecha):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "backlog")

    respuesta = cambiar(client, cabeceras, registro["id"], status="playing", status_date=fecha)

    assert respuesta.status_code == 422
    assert detalle(client, cabeceras, registro["id"]).json() == registro


def test_status_date_null_sin_status_es_422(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "backlog")

    assert cambiar(client, cabeceras, registro["id"], status_date=None).status_code == 422
    # Con status, null significa "sin fecha": se usa la de hoy.
    assert cambiar(client, cabeceras, registro["id"], status="playing",
                   status_date=None).status_code == 200


def test_una_nota_vacia_es_lo_mismo_que_no_tener_nota(client, juego, consola, db):
    cabeceras = sesion(client)
    otro = crear_juego(db, "Otro", consola)

    nuevo = agregado(client, cabeceras, otro.id, notes="")
    assert (nuevo["notes"], nuevo["has_notes"]) == (None, False)

    registro = agregado(client, cabeceras, juego.id, notes="algo")
    cambiado = cambiar(client, cabeceras, registro["id"], notes="").json()
    assert (cambiado["notes"], cambiado["has_notes"]) == (None, False)
    assert detalle(client, cabeceras, registro["id"]).json()["notes"] is None
