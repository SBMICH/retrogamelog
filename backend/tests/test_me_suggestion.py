"""Sugerencia de qué jugar: un juego al azar del backlog, con pesos por prioridad (H10)."""

import pytest
from sqlalchemy import func, select

from app.api.routes import me_stats
from app.api.routes.me_stats import get_random
from app.main import app
from app.models import LogEntry, UserGame
from catalog_fakes import client, crear_consola, crear_juego, sesion, sin_red  # noqa: F401
from registro_fakes import REGISTRO_JUEGOS, agregado

SUGERENCIA = "/api/v1/me/suggestion"


class AzarFijo:
    """Sustituye al generador de azar: `random()` devuelve siempre el número fijado."""

    def __init__(self, valor: float):
        self.valor = valor

    def random(self) -> float:
        return self.valor


def fijar_azar(valor: float):
    app.dependency_overrides[get_random] = lambda: AzarFijo(valor)


@pytest.fixture(autouse=True)
def limpiar_azar():
    yield
    app.dependency_overrides.pop(get_random, None)


def sugerir(client, cabeceras, **params):
    return client.get(SUGERENCIA, params=params, headers=cabeceras)


@pytest.fixture
def consola(db):
    return crear_consola(db, "Consola Uno", external_id="7")


@pytest.fixture
def otra_consola(db):
    return crear_consola(db, "Consola Dos", external_id="8")


@pytest.fixture
def ana(client):
    return sesion(client, "ana")


@pytest.fixture
def beto(client):
    return sesion(client, "beto")


@pytest.fixture
def backlog(db, client, ana, consola):
    """Cuatro juegos de backlog, en este orden de ID: alta (peso 3), media (2), baja (1), sin (1)."""
    registros = {}
    for nombre, prioridad in [("alta", 1), ("media", 2), ("baja", 3), ("sin", None)]:
        juego = crear_juego(db, f"Juego {nombre}", consola)
        campos = {} if prioridad is None else {"priority": prioridad}
        registros[nombre] = agregado(client, ana, juego.id, "backlog", **campos)["id"]
    return registros


# --- Sesión y vacíos -------------------------------------------------------------------------------


def test_exige_sesion(client):
    assert client.get(SUGERENCIA).status_code == 401


def test_backlog_vacio_es_404_con_mensaje(client, ana):
    respuesta = sugerir(client, ana)
    assert respuesta.status_code == 404
    assert respuesta.json()["detail"] == "No tienes juegos en el backlog."


def test_otros_estados_nunca_salen(db, client, ana, consola):
    for i, estado in enumerate(["playing", "completed", "dropped"]):
        agregado(client, ana, crear_juego(db, f"Juego {i}", consola).id, estado)
    assert sugerir(client, ana).status_code == 404
    fijar_azar(0.5)
    assert sugerir(client, ana).status_code == 404


# --- Pesos ---------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("azar", "esperado"),
    [
        (0.0, "alta"),
        (2.9 / 7, "alta"),  # los tres primeros séptimos son de la prioridad alta
        (3.1 / 7, "media"),
        (4.9 / 7, "media"),
        (5.1 / 7, "baja"),
        (5.9 / 7, "baja"),
        (6.1 / 7, "sin"),  # sin prioridad pesa 1, igual que la baja
        (0.999999, "sin"),
    ],
)
def test_los_pesos_son_3_2_1_1(client, ana, backlog, azar, esperado):
    fijar_azar(azar)
    respuesta = sugerir(client, ana)
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["id"] == backlog[esperado]


def test_en_el_borde_exacto_de_un_tramo_sale_el_siguiente(client, ana, backlog):
    # 3/7 * 7 = 3 exacto: el tramo de "alta" es [0, 3), así que el 3 ya es de "media".
    fijar_azar(3 / 7)
    assert sugerir(client, ana).json()["id"] == backlog["media"]
    # 5/7 * 7 = 5: fin de "media" (tramo [3, 5)), empieza "baja".
    fijar_azar(5 / 7)
    assert sugerir(client, ana).json()["id"] == backlog["baja"]


def test_si_el_juego_elegido_se_borra_antes_de_leerlo_es_404(client, ana, backlog, monkeypatch):
    # Simula la carrera: la elección devuelve un registro que ya no existe.
    monkeypatch.setattr(me_stats.suggestion_service, "pick_backlog_game", lambda *a, **k: 999999)
    respuesta = sugerir(client, ana)
    assert respuesta.status_code == 404
    assert respuesta.json()["detail"] == "No tienes juegos en el backlog."


def test_sin_sustituir_el_azar_sale_un_juego_del_backlog(client, ana, backlog):
    for _ in range(5):
        respuesta = sugerir(client, ana)
        assert respuesta.status_code == 200
        assert respuesta.json()["id"] in backlog.values()


def test_los_juegos_de_otros_estados_no_ocupan_tramo(db, client, ana, consola):
    jugando = agregado(client, ana, crear_juego(db, "Jugando", consola).id, "playing", priority=1)
    pendiente = agregado(client, ana, crear_juego(db, "Pendiente", consola).id, "backlog")
    for azar in (0.0, 0.5, 0.999999):
        fijar_azar(azar)
        assert sugerir(client, ana).json()["id"] == pendiente["id"]
    assert jugando["id"] != pendiente["id"]


# --- Forma de la respuesta ----------------------------------------------------------------------------


def test_responde_el_mismo_elemento_que_el_listado(db, client, ana, consola):
    juego = crear_juego(db, "Único", consola, icon_url="https://img/u.png")
    agregado(client, ana, juego.id, "backlog", priority=2, rating=6, notes="nota privada")
    elemento = client.get(REGISTRO_JUEGOS, headers=ana).json()["items"][0]
    respuesta = sugerir(client, ana)
    assert respuesta.status_code == 200
    assert respuesta.json() == elemento
    assert set(elemento) == {"id", "game", "status", "rating", "priority", "has_notes", "created_at", "updated_at"}
    assert "nota privada" not in respuesta.text


# --- Filtro por consola ---------------------------------------------------------------------------------


def test_filtra_por_consola(db, client, ana, consola, otra_consola):
    uno = agregado(client, ana, crear_juego(db, "En Uno", consola).id)
    dos = agregado(client, ana, crear_juego(db, "En Dos", otra_consola).id)
    for azar in (0.0, 0.999999):
        fijar_azar(azar)
        assert sugerir(client, ana, platform_id=consola.id).json()["id"] == uno["id"]
        assert sugerir(client, ana, platform_id=otra_consola.id).json()["id"] == dos["id"]


def test_consola_sin_backlog_o_inexistente_es_404(db, client, ana, consola, otra_consola):
    agregado(client, ana, crear_juego(db, "Terminado", otra_consola).id, "completed")
    agregado(client, ana, crear_juego(db, "En Uno", consola).id, "backlog")
    for platform_id in (otra_consola.id, 999999):
        respuesta = sugerir(client, ana, platform_id=platform_id)
        assert respuesta.status_code == 404
        assert respuesta.json()["detail"] == "No tienes juegos en el backlog de esa consola."


@pytest.mark.parametrize("valor", ["0", "-1", "abc", "1.5", "", "2147483648"])
def test_platform_id_invalido_es_422(client, ana, valor):
    assert client.get(f"{SUGERENCIA}?platform_id={valor}", headers=ana).status_code == 422


# --- Cada usuario ve lo suyo y el GET no escribe ---------------------------------------------------


def test_solo_mira_el_backlog_del_usuario_autenticado(db, client, ana, beto, consola):
    juego = crear_juego(db, "Compartido", consola)
    otro = crear_juego(db, "Solo de Beto", consola)
    de_ana = agregado(client, ana, juego.id, "backlog")
    agregado(client, beto, juego.id, "backlog", priority=1)
    de_beto = agregado(client, beto, otro.id, "backlog", priority=1)
    for azar in (0.0, 0.5, 0.999999):
        fijar_azar(azar)
        assert sugerir(client, ana).json()["id"] == de_ana["id"]
    fijar_azar(0.999999)
    assert sugerir(client, beto).json()["id"] == de_beto["id"]


def test_si_solo_otro_tiene_backlog_es_404(db, client, ana, beto, consola):
    agregado(client, beto, crear_juego(db, "De Beto", consola).id, "backlog")
    assert sugerir(client, ana).status_code == 404


def test_el_get_no_escribe_nada(db, client, ana, backlog):
    def instantanea():
        db.rollback()
        filas = db.execute(
            select(UserGame.id, UserGame.status, UserGame.priority, UserGame.updated_at).order_by(UserGame.id)
        ).all()
        return filas, db.scalar(select(func.count()).select_from(LogEntry))

    antes = instantanea()
    for azar in (0.0, 0.5, 0.999999):
        fijar_azar(azar)
        sugerir(client, ana)
    assert instantanea() == antes
