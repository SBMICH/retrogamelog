"""Estadísticas personales: totales, consolas, calificación media y terminados por año (H9)."""

import pytest
from sqlalchemy import func, select

from app.models import LogEntry, UserGame
from catalog_fakes import client, crear_consola, crear_juego, sesion, sin_red  # noqa: F401
from registro_fakes import REGISTRO_JUEGOS, agregado, cambiar

ESTADISTICAS = "/api/v1/me/stats"


def estadisticas(client, cabeceras) -> dict:
    respuesta = client.get(ESTADISTICAS, headers=cabeceras)
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


def terminar(client, cabeceras, registro_id, fecha):
    """Entrada `completed` manual en el historial (no cambia el estado del juego)."""
    respuesta = client.post(
        f"{REGISTRO_JUEGOS}/{registro_id}/log",
        json={"kind": "completed", "entry_date": fecha},
        headers=cabeceras,
    )
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()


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


# --- Sesión y usuario sin datos ------------------------------------------------------------------


def test_exige_sesion(client):
    assert client.get(ESTADISTICAS).status_code == 401


def test_usuario_sin_juegos_recibe_ceros(client, ana):
    assert estadisticas(client, ana) == {
        "total": 0,
        "by_status": {"playing": 0, "backlog": 0, "completed": 0, "dropped": 0},
        "by_platform": [],
        "average_rating": None,
        "rated_count": 0,
        "completed_by_year": [],
    }


# --- Totales ---------------------------------------------------------------------------------------


def test_total_y_por_estado_con_las_cuatro_claves(db, client, ana, consola):
    for i, estado in enumerate(["backlog", "backlog", "playing", "completed"]):
        agregado(client, ana, crear_juego(db, f"Juego {i}", consola).id, estado)
    cuerpo = estadisticas(client, ana)
    assert cuerpo["total"] == 4
    assert cuerpo["by_status"] == {"playing": 1, "backlog": 2, "completed": 1, "dropped": 0}


def test_por_consola_cuenta_todos_los_estados_y_ordena(db, client, ana, consola, otra_consola):
    vacia = crear_consola(db, "Consola Vacia", external_id="9")
    zeta = crear_consola(db, "Zeta", external_id="10")
    alfa = crear_consola(db, "Alfa", external_id="11")
    medio = crear_consola(db, "Medio", external_id="12")
    # Zeta, Alfa y Medio empatan con 1: el desempate es por nombre, no por ID (Zeta tiene el menor
    # ID y Medio el mayor, así que ni el ID ascendente ni el descendente dan Alfa, Medio, Zeta).
    juegos = [
        (consola, "backlog"),
        (consola, "completed"),
        (consola, "dropped"),
        (zeta, "playing"),
        (alfa, "backlog"),
        (medio, "backlog"),
    ]
    for i, (plataforma, estado) in enumerate(juegos):
        agregado(client, ana, crear_juego(db, f"Juego {i}", plataforma).id, estado)
    # Un juego de una consola sin nada en mi registro no la hace aparecer.
    crear_juego(db, "Suelto", vacia)
    por_consola = estadisticas(client, ana)["by_platform"]
    assert [(p["platform"]["name"], p["count"]) for p in por_consola] == [
        ("Consola Uno", 3),
        ("Alfa", 1),
        ("Medio", 1),
        ("Zeta", 1),
    ]
    assert set(por_consola[0]["platform"]) == {"id", "name", "short_name"}
    assert por_consola[0]["platform"]["id"] == consola.id


# --- Calificación media ------------------------------------------------------------------------------


def test_media_redondea_a_un_decimal_hacia_arriba_y_cuenta_calificados(db, client, ana, consola):
    for i, nota in enumerate([7, 7, 7, 8, None]):
        agregado(client, ana, crear_juego(db, f"Juego {i}", consola).id, rating=nota)
    cuerpo = estadisticas(client, ana)
    # (7 + 7 + 7 + 8) / 4 = 7.25 -> 7.3; el juego sin calificar no entra en la media.
    assert cuerpo["average_rating"] == 7.3
    assert cuerpo["rated_count"] == 4


def test_sin_calificaciones_la_media_es_null(db, client, ana, consola):
    agregado(client, ana, crear_juego(db, "Sin nota", consola).id)
    cuerpo = estadisticas(client, ana)
    assert cuerpo["average_rating"] is None
    assert cuerpo["rated_count"] == 0


# --- Terminados por año ----------------------------------------------------------------------------


def test_cuenta_entradas_automaticas_y_manuales_por_ano(db, client, ana, consola):
    a = crear_juego(db, "A", consola, icon_url="https://img/a.png", cover_url="https://img/a-c.png")
    b = crear_juego(db, "B", consola)
    c = crear_juego(db, "C", consola)
    # Automática (al agregar como terminado, con fecha) y dos manuales: A termina 3 veces.
    registro_a = agregado(client, ana, a.id, "completed", status_date="2024-05-01")
    terminar(client, ana, registro_a["id"], "2024-08-01")
    terminar(client, ana, registro_a["id"], "2023-12-31")
    registro_b = agregado(client, ana, b.id, "backlog")
    cambiar(client, ana, registro_b["id"], status="completed", status_date="2024-06-01")
    registro_c = agregado(client, ana, c.id, "completed", status_date="2022-01-01")

    anos = estadisticas(client, ana)["completed_by_year"]
    assert [(y["year"], y["total"]) for y in anos] == [(2024, 3), (2023, 1), (2022, 1)]
    juegos_2024 = anos[0]["games"]
    assert [(g["user_game_id"], g["times"]) for g in juegos_2024] == [
        (registro_a["id"], 2),
        (registro_b["id"], 1),
    ]
    primero = juegos_2024[0]
    assert primero["cover_url"] == "https://img/a-c.png"
    assert primero["game"] == {
        "id": a.id,
        "title": "A",
        "platform": {"id": consola.id, "name": "Consola Uno", "short_name": "Conso"},
        "release_year": None,
        "icon_url": "https://img/a.png",
    }
    assert juegos_2024[1]["cover_url"] is None
    assert [g["user_game_id"] for g in anos[1]["games"]] == [registro_a["id"]]
    assert [g["user_game_id"] for g in anos[2]["games"]] == [registro_c["id"]]


def test_el_total_del_ano_cuenta_las_veces(db, client, ana, consola):
    a = agregado(client, ana, crear_juego(db, "A", consola).id, "completed", status_date="2024-01-10")
    terminar(client, ana, a["id"], "2024-02-10")
    b = agregado(client, ana, crear_juego(db, "B", consola).id, "completed", status_date="2024-03-10")
    (ano,) = estadisticas(client, ana)["completed_by_year"]
    assert ano["total"] == 3
    assert len(ano["games"]) == 2
    assert {g["user_game_id"]: g["times"] for g in ano["games"]} == {a["id"]: 2, b["id"]: 1}


def test_juegos_del_ano_van_por_titulo_y_luego_por_id(db, client, ana, consola):
    registros = {}
    for titulo in ["Zelda", "Mario", "Mario", "Alex"]:
        registro = agregado(
            client, ana, crear_juego(db, titulo, consola).id, "completed", status_date="2024-01-01"
        )
        registros.setdefault(titulo, []).append(registro["id"])
    (ano,) = estadisticas(client, ana)["completed_by_year"]
    esperado = registros["Alex"] + registros["Mario"] + registros["Zelda"]
    assert [g["user_game_id"] for g in ano["games"]] == esperado
    assert [g["game"]["title"] for g in ano["games"]] == ["Alex", "Mario", "Mario", "Zelda"]


def test_solo_cuentan_las_entradas_completed(db, client, ana, consola):
    registro = agregado(client, ana, crear_juego(db, "A", consola).id, "playing", status_date="2024-01-01")
    for tipo in ["started", "dropped", "replayed", "note"]:
        respuesta = client.post(
            f"{REGISTRO_JUEGOS}/{registro['id']}/log",
            json={"kind": tipo, "entry_date": "2024-02-02"},
            headers=ana,
        )
        assert respuesta.status_code == 201, respuesta.text
    assert estadisticas(client, ana)["completed_by_year"] == []


def test_editar_la_fecha_de_una_entrada_la_mueve_de_ano(db, client, ana, consola):
    registro = agregado(client, ana, crear_juego(db, "A", consola).id, "completed", status_date="2024-05-01")
    entrada = registro["log"][0]
    assert entrada["kind"] == "completed"
    respuesta = client.patch(
        f"/api/v1/me/log/{entrada['id']}", json={"entry_date": "2021-05-01"}, headers=ana
    )
    assert respuesta.status_code == 200
    anos = estadisticas(client, ana)["completed_by_year"]
    assert [(y["year"], y["total"]) for y in anos] == [(2021, 1)]


def test_borrar_la_entrada_la_quita_de_las_estadisticas(db, client, ana, consola):
    registro = agregado(client, ana, crear_juego(db, "A", consola).id, "completed", status_date="2024-05-01")
    extra = terminar(client, ana, registro["id"], "2024-06-01")
    assert estadisticas(client, ana)["completed_by_year"][0]["total"] == 2
    assert client.delete(f"/api/v1/me/log/{extra['id']}", headers=ana).status_code == 204
    (ano,) = estadisticas(client, ana)["completed_by_year"]
    assert (ano["total"], ano["games"][0]["times"]) == (1, 1)
    entrada = registro["log"][0]
    assert client.delete(f"/api/v1/me/log/{entrada['id']}", headers=ana).status_code == 204
    assert estadisticas(client, ana)["completed_by_year"] == []


# --- Cada usuario ve lo suyo y el GET no escribe ---------------------------------------------------


def test_solo_cuenta_los_datos_del_usuario_autenticado(db, client, ana, beto, consola, otra_consola):
    de_ana = crear_juego(db, "De Ana", consola)
    de_beto = crear_juego(db, "De Beto", otra_consola)
    agregado(client, ana, de_ana.id, "completed", status_date="2024-01-01", rating=10)
    registro_beto = agregado(client, beto, de_beto.id, "completed", status_date="2020-01-01", rating=2)
    terminar(client, beto, registro_beto["id"], "2020-02-01")

    cuerpo_ana = estadisticas(client, ana)
    assert cuerpo_ana["total"] == 1
    assert cuerpo_ana["by_status"]["completed"] == 1
    assert [p["platform"]["name"] for p in cuerpo_ana["by_platform"]] == ["Consola Uno"]
    assert cuerpo_ana["average_rating"] == 10.0
    assert [(y["year"], y["total"]) for y in cuerpo_ana["completed_by_year"]] == [(2024, 1)]

    cuerpo_beto = estadisticas(client, beto)
    assert cuerpo_beto["average_rating"] == 2.0
    assert [(y["year"], y["total"]) for y in cuerpo_beto["completed_by_year"]] == [(2020, 2)]


def test_el_get_no_escribe_nada(db, client, ana, consola):
    registro = agregado(client, ana, crear_juego(db, "A", consola).id, "completed", status_date="2024-05-01", rating=5)

    def instantanea():
        db.rollback()  # lee lo ya confirmado, no una lectura vieja de esta sesión
        filas = db.execute(
            select(UserGame.id, UserGame.status, UserGame.rating, UserGame.updated_at).order_by(UserGame.id)
        ).all()
        return filas, db.scalar(select(func.count()).select_from(LogEntry))

    antes = instantanea()
    for _ in range(2):
        estadisticas(client, ana)
    assert instantanea() == antes
    assert registro["id"] == antes[0][0][0]
