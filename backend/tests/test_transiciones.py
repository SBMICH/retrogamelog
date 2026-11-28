"""Tabla de transiciones de estado de docs/diseno-bd.md: las 17 filas, por la API y en el servicio."""

from datetime import datetime, timezone

import pytest

from app.models import GameStatus, LogKind
from app.services.user_games import transition_kind
from registro_fakes import agregado, agregar, cambiar, entradas
from catalog_fakes import client, crear_consola, crear_juego, sesion, sin_red  # noqa: F401

NUEVO = None

# Copia independiente de la tabla del documento: (estado anterior, estado nuevo, entrada creada).
# Son 16 filas con estado distinto; la 17.ª ("cualquiera" hacia el mismo) se prueba aparte, para
# los cuatro estados.
FILAS = [
    (NUEVO, "backlog", None),
    (NUEVO, "playing", "started"),
    (NUEVO, "completed", "completed"),
    (NUEVO, "dropped", "dropped"),
    ("backlog", "playing", "started"),
    ("backlog", "completed", "completed"),
    ("backlog", "dropped", "dropped"),
    ("playing", "completed", "completed"),
    ("playing", "dropped", "dropped"),
    ("playing", "backlog", None),
    ("completed", "playing", "replayed"),
    ("completed", "dropped", "dropped"),
    ("completed", "backlog", None),
    ("dropped", "playing", "started"),
    ("dropped", "completed", "completed"),
    ("dropped", "backlog", None),
]
ESTADOS = ["backlog", "playing", "completed", "dropped"]
ANTES = "2020-01-01"
DESPUES = "2021-02-03"


@pytest.fixture
def juego(db):
    consola = crear_consola(db)
    return crear_juego(db, "Juego de prueba", consola)


def ids(fila):
    antes, despues, _ = fila
    return f"{antes or 'nuevo'}-a-{despues}"


@pytest.mark.parametrize("fila", FILAS, ids=ids)
def test_servicio_sigue_la_tabla(fila):
    antes, despues, esperado = fila
    resultado = transition_kind(
        GameStatus(antes) if antes else None, GameStatus(despues)
    )
    assert (resultado.value if resultado else None) == esperado


@pytest.mark.parametrize("estado", ESTADOS)
def test_servicio_el_mismo_estado_no_crea_entrada(estado):
    assert transition_kind(GameStatus(estado), GameStatus(estado)) is None


def test_la_tabla_cubre_todos_los_pares_de_estados():
    # 4 estados nuevos + 4 anteriores x 3 distintos = 16, más "el mismo" = 17 filas del documento.
    pares = {(a, d) for a, d, _ in FILAS}
    esperados = {(None, e) for e in ESTADOS} | {(a, d) for a in ESTADOS for d in ESTADOS if a != d}
    assert pares == esperados
    assert len(FILAS) + 1 == 17
    # Las entradas que existen en el servicio son solo las del enum.
    assert {e for _, _, e in FILAS if e} <= {k.value for k in LogKind}


@pytest.mark.parametrize("fila", FILAS, ids=ids)
def test_api_crea_exactamente_la_entrada_de_la_tabla(client, juego, fila):
    antes, despues, esperado = fila
    cabeceras = sesion(client)
    if antes is NUEVO:
        registro = agregado(client, cabeceras, juego.id, despues, status_date=DESPUES)
        previas = []
    else:
        inicial = agregado(client, cabeceras, juego.id, antes, status_date=ANTES)
        previas = inicial["log"]
        respuesta = cambiar(client, cabeceras, inicial["id"], status=despues, status_date=DESPUES)
        assert respuesta.status_code == 200, respuesta.text
        registro = respuesta.json()

    nuevas = [e for e in registro["log"] if e["entry_date"] == DESPUES]
    assert registro["status"] == despues
    assert [e["kind"] for e in nuevas] == ([esperado] if esperado else [])
    if esperado:
        assert nuevas[0]["note"] is None
    # Nada más se creó ni se tocó: lo anterior sigue igual que al agregar el juego.
    assert [e for e in registro["log"] if e["entry_date"] == ANTES] == previas
    assert len(registro["log"]) == len(previas) + len(nuevas)


@pytest.mark.parametrize("estado", ESTADOS)
def test_api_el_mismo_estado_no_crea_entrada(client, juego, estado):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, estado, status_date=ANTES)
    antes = entradas(client, cabeceras, registro["id"])

    respuesta = cambiar(client, cabeceras, registro["id"], status=estado, status_date=DESPUES)

    assert respuesta.status_code == 200
    assert entradas(client, cabeceras, registro["id"]) == antes


def test_la_fecha_por_defecto_es_la_de_hoy_en_utc(client, juego):
    cabeceras = sesion(client)
    hoy_antes = datetime.now(timezone.utc).date().isoformat()
    registro = agregado(client, cabeceras, juego.id, "playing")
    cambio = cambiar(client, cabeceras, registro["id"], status="completed").json()
    hoy_despues = datetime.now(timezone.utc).date().isoformat()

    fechas = {e["entry_date"] for e in cambio["log"]}
    assert len(cambio["log"]) == 2
    assert fechas <= {hoy_antes, hoy_despues}


def test_una_rejugada_pasa_de_terminado_a_jugando(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "completed", status_date="2019-05-05")
    cambiar(client, cabeceras, registro["id"], status="playing", status_date="2020-06-06")
    cambiar(client, cabeceras, registro["id"], status="completed", status_date="2020-07-07")

    assert entradas(client, cabeceras, registro["id"]) == [
        ("completed", "2020-07-07"),
        ("replayed", "2020-06-06"),
        ("completed", "2019-05-05"),
    ]


def test_estado_invalido_es_422(client, juego):
    cabeceras = sesion(client)
    assert agregar(client, cabeceras, juego.id, "terminado").status_code == 422
    registro = agregado(client, cabeceras, juego.id)
    assert cambiar(client, cabeceras, registro["id"], status="started").status_code == 422
