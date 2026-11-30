"""Ficha de un juego (GET) y descarga de detalles (POST), siempre con la API simulada."""

import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC

import httpx
import pytest
from catalog_fakes import (  # noqa: F401
    FakeGameApi,
    client,
    crear_consola,
    crear_juego,
    ra,
    respuesta_juego,
    sesion,
    sin_red,
)
from fastapi.testclient import TestClient
from importer_fakes import FAKE_KEY
from sqlalchemy import func, select, text
from sqlalchemy.exc import OperationalError

from app.core.config import MAX_DETAILS_REQUESTS
from app.main import app
from app.models import DetailsUsage, Game, GameGenre, Genre
from app.services import game_details, ra_game


def ficha(client, juego_id):
    return client.get(f"/api/v1/games/{juego_id}")


def detalles(client, juego_id, cabeceras):
    return client.post(f"/api/v1/games/{juego_id}/details", headers=cabeceras)


@pytest.fixture
def juego(db):
    consola = crear_consola(db, "Consola Uno", external_id="7")
    return crear_juego(db, "Juego de prueba", consola, external_id="55")


# --- GET ---------------------------------------------------------------------------------------


def test_ficha_publica_con_lo_guardado(db, client):
    from datetime import datetime

    consola = crear_consola(db, "Consola Uno")
    juego = crear_juego(
        db,
        "Ficha",
        consola,
        año=1994,
        generos=["Rol", "Aventura"],
        developer="Estudio X",
        icon_url="https://x.example/i.png",
        cover_url="https://x.example/c.png",
        details_fetched_at=datetime(2026, 1, 1, tzinfo=UTC),
    )
    cuerpo = ficha(client, juego.id).json()  # sin token
    assert cuerpo == {
        "id": juego.id,
        "title": "Ficha",
        "platform": {"id": consola.id, "name": "Consola Uno", "short_name": "Conso"},
        "release_year": 1994,
        "developer": "Estudio X",
        "genres": [
            {"id": cuerpo["genres"][0]["id"], "name": "Aventura"},
            {"id": cuerpo["genres"][1]["id"], "name": "Rol"},
        ],
        "icon_url": "https://x.example/i.png",
        "cover_url": "https://x.example/c.png",
        "has_details": True,
        "details_fetched_at": "2026-01-01T00:00:00Z",
    }


def test_ficha_sin_detalles_y_sin_exponer_la_fuente(db, client, juego):
    cuerpo = ficha(client, juego.id).json()
    assert cuerpo["has_details"] is False and cuerpo["details_fetched_at"] is None
    assert cuerpo["genres"] == [] and cuerpo["cover_url"] is None
    assert "source" not in cuerpo and "external_id" not in cuerpo


def test_ficha_inexistente_o_con_id_invalido(client):
    assert ficha(client, 999999).status_code == 404
    assert ficha(client, 0).status_code == 422
    assert ficha(client, 99999999999).status_code == 422
    assert ficha(client, "abc").status_code == 422


def test_el_get_nunca_llama_a_la_api_ni_escribe(db, client, juego, ra):
    ficha(client, juego.id)
    assert ra.llamadas == 0
    db.expire_all()
    assert db.get(Game, juego.id).details_fetched_at is None


# --- POST: camino correcto ---------------------------------------------------------------------


def test_post_requiere_sesion(client, juego, ra):
    assert client.post(f"/api/v1/games/{juego.id}/details").status_code == 401
    assert ra.llamadas == 0


def test_post_descarga_y_guarda_los_detalles(db, client, juego, ra):
    cabeceras = sesion(client)
    respuesta = detalles(client, juego.id, cabeceras)
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["has_details"] is True and cuerpo["details_fetched_at"] is not None
    assert cuerpo["release_year"] == 1992
    assert cuerpo["developer"] == "Estudio Inventado"
    assert [g["name"] for g in cuerpo["genres"]] == ["Platformer"]
    assert cuerpo["cover_url"] == "https://media.retroachievements.org/Images/051872.png"
    assert cuerpo["icon_url"] == "https://media.retroachievements.org/Images/067895.png"

    assert ra.llamadas == 1
    peticion = ra.peticiones[0]
    assert peticion.url.path.endswith("API_GetGame.php") and peticion.url.params["i"] == "55"
    # Lo guardado coincide con lo que devuelve el GET.
    assert ficha(client, juego.id).json() == cuerpo


def test_si_ya_estan_guardados_no_llama(db, client, juego, ra):
    cabeceras = sesion(client)
    detalles(client, juego.id, cabeceras)
    segunda = detalles(client, juego.id, cabeceras)
    assert segunda.status_code == 200 and segunda.json()["has_details"] is True
    assert ra.llamadas == 1


def test_genero_existente_no_se_duplica(db, client, ra):
    consola = crear_consola(db, external_id="7")
    uno = crear_juego(db, "Uno", consola, external_id="1")
    dos = crear_juego(db, "Dos", consola, external_id="2")
    cabeceras = sesion(client)
    detalles(client, uno.id, cabeceras)
    detalles(client, dos.id, cabeceras)
    assert ra.llamadas == 2
    assert db.scalar(select(func.count()).select_from(Genre)) == 1
    assert db.scalar(select(func.count()).select_from(GameGenre)) == 2


def test_genero_vacio_y_fecha_o_imagenes_raras(db, client, juego, ra):
    ra.cuerpo = respuesta_juego(
        Genre="", Released="1993-05-01", Developer="", ImageBoxArt="http://malo.example/x.png",
        ImageIcon=None,
    )
    cuerpo = detalles(client, juego.id, sesion(client)).json()
    assert cuerpo["genres"] == [] and cuerpo["developer"] is None
    assert cuerpo["release_year"] == 1993
    assert cuerpo["cover_url"] is None and cuerpo["icon_url"] is None
    assert cuerpo["has_details"] is True  # se pidió, aunque vengan vacíos


def test_fecha_ilegible_deja_el_año_vacio(db, client, juego, ra):
    ra.cuerpo = respuesta_juego(Released="0000-00-00 00:00:00")
    assert detalles(client, juego.id, sesion(client)).json()["release_year"] is None


# --- POST: casos que no llaman o fallan --------------------------------------------------------


def test_post_de_juego_inexistente_es_404(client, ra):
    assert detalles(client, 999999, sesion(client)).status_code == 404
    assert ra.llamadas == 0


def test_juegos_de_otra_fuente_no_llaman(db, client, ra):
    consola = crear_consola(db, "Inventada", source="ejemplo", external_id="1")
    juego = crear_juego(db, "Inventado", consola, source="ejemplo", external_id="1")
    respuesta = detalles(client, juego.id, sesion(client))
    assert respuesta.status_code == 200 and respuesta.json()["has_details"] is False
    assert ra.llamadas == 0


def test_sin_clave_responde_503_y_no_llama(db, client, juego, ra, monkeypatch):
    monkeypatch.delenv("RETROACHIEVEMENTS_API_KEY")
    respuesta = detalles(client, juego.id, sesion(client))
    assert respuesta.status_code == 503
    assert ra.llamadas == 0
    assert ficha(client, juego.id).json()["has_details"] is False


@pytest.mark.parametrize("estado, intentos", [(500, 2), (404, 1), (401, 1)])
def test_si_la_api_externa_falla_responde_502(db, client, juego, ra, caplog, estado, intentos):
    ra.estado = estado
    caplog.set_level(logging.DEBUG)
    respuesta = detalles(client, juego.id, sesion(client))
    assert respuesta.status_code == 502
    # Solo los errores 5xx se reintentan, y una sola vez.
    assert ra.llamadas == intentos
    assert FAKE_KEY not in respuesta.text and "error del servidor externo" not in respuesta.text
    assert FAKE_KEY not in caplog.text
    assert ficha(client, juego.id).json()["has_details"] is False


def test_un_429_externo_con_retry_after_responde_502_sin_dormir(db, client, juego, ra, monkeypatch):
    """El cliente de detalles nunca espera: ni a Retry-After ni entre intentos."""
    ra.estado = 429
    ra.cabeceras = {"Retry-After": "120"}
    pausas = []
    real_sleep = time.sleep
    monkeypatch.setattr(time, "sleep", lambda segundos: (pausas.append(segundos), real_sleep(0))[1])
    cabeceras = sesion(client)
    pausas.clear()  # las esperas anteriores (si las hubiera) no son de esta petición

    inicio = time.monotonic()
    respuesta = detalles(client, juego.id, cabeceras)
    duracion = time.monotonic() - inicio

    assert respuesta.status_code == 502
    assert ra.llamadas == 1  # sin reintento
    assert [p for p in pausas if p > 0] == []
    assert duracion < 3  # con Retry-After de 120 s
    assert db.get(Game, juego.id).details_fetched_at is None


def test_un_fallo_de_red_se_reintenta_una_vez_sin_dormir(db, client, juego, ra):
    ra.excepcion = httpx.ReadTimeout("tiempo agotado")
    inicio = time.monotonic()
    respuesta = detalles(client, juego.id, sesion(client))
    assert respuesta.status_code == 502
    assert ra.llamadas == 2
    assert time.monotonic() - inicio < 3
    assert "tiempo agotado" not in respuesta.text


def test_los_limites_de_tiempo_del_cliente_de_detalles():
    assert ra_game.TIMEOUT.connect == 5.0 and ra_game.TIMEOUT.read == 5.0
    assert ra_game.MAX_ATTEMPTS == 2


@pytest.mark.parametrize(
    "cuerpo",
    [{}, [], {"success": False}, respuesta_juego(ConsoleID=99), respuesta_juego(ConsoleID="7")],
)
def test_respuestas_inesperadas_dan_502(db, client, juego, ra, cuerpo):
    ra.cuerpo = cuerpo
    assert detalles(client, juego.id, sesion(client)).status_code == 502
    assert db.get(Game, juego.id).details_fetched_at is None


def test_la_clave_no_aparece_en_respuestas_ni_registros(db, client, juego, ra, caplog):
    caplog.set_level(logging.DEBUG)
    respuesta = detalles(client, juego.id, sesion(client))
    assert respuesta.status_code == 200
    assert FAKE_KEY not in respuesta.text and FAKE_KEY not in caplog.text
    assert FAKE_KEY not in str(respuesta.headers)


# --- Límite por usuario ------------------------------------------------------------------------


def preparar_juegos(db, cantidad):
    consola = crear_consola(db, external_id="7")
    return [crear_juego(db, f"J{n}", consola, external_id=str(n)) for n in range(cantidad)]


def test_limite_por_usuario_con_429(db, client, ra):
    juegos = preparar_juegos(db, MAX_DETAILS_REQUESTS + 2)
    ana = sesion(client, "ana")
    for juego in juegos[:MAX_DETAILS_REQUESTS]:
        assert detalles(client, juego.id, ana).status_code == 200
    siguiente = detalles(client, juegos[-2].id, ana)
    assert siguiente.status_code == 429
    assert 1 <= int(siguiente.headers["Retry-After"]) <= 3600
    assert ra.llamadas == MAX_DETAILS_REQUESTS
    # Pedir uno ya descargado no cuenta ni llama.
    assert detalles(client, juegos[0].id, ana).status_code == 200
    # El límite es por usuario: otro usuario sigue pudiendo.
    assert detalles(client, juegos[-1].id, sesion(client, "beto")).status_code == 200


def test_el_limite_se_reinicia_pasada_la_ventana(db, client, ra):
    juegos = preparar_juegos(db, MAX_DETAILS_REQUESTS + 1)
    ana = sesion(client, "ana")
    for juego in juegos[:MAX_DETAILS_REQUESTS]:
        detalles(client, juego.id, ana)
    assert detalles(client, juegos[-1].id, ana).status_code == 429
    db.execute(text("UPDATE details_usage SET window_start = now() - interval '61 minutes'"))
    db.commit()
    assert detalles(client, juegos[-1].id, ana).status_code == 200


def test_un_fallo_externo_tambien_cuenta_para_el_limite(db, client, ra):
    juegos = preparar_juegos(db, MAX_DETAILS_REQUESTS + 1)
    ra.estado = 500
    ana = sesion(client, "ana")
    for juego in juegos[:MAX_DETAILS_REQUESTS]:
        assert detalles(client, juego.id, ana).status_code == 502
    assert detalles(client, juegos[-1].id, ana).status_code == 429
    uso = db.scalar(select(DetailsUsage.requests))
    assert uso == MAX_DETAILS_REQUESTS + 1


# --- Peticiones simultáneas --------------------------------------------------------------------


def test_peticiones_simultaneas_hacen_una_sola_llamada(db, juego, ra):
    ra.demora = 0.8  # la primera tarda: las demás llegan mientras tanto
    juego_id = juego.id  # los hilos no deben tocar la sesión de la fixture
    respuestas = lanzar_a_la_vez(juego_id, 4)

    assert [r.status_code for r in respuestas] == [200] * 4
    assert all(r.json()["has_details"] for r in respuestas)
    assert ra.llamadas == 1
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(GameGenre)) == 1


def lanzar_a_la_vez(juego_id, cantidad):
    """Registra `cantidad` usuarios y hace que pidan a la vez los detalles del mismo juego."""
    with TestClient(app) as cliente:
        cabeceras = [sesion(cliente, f"usr{n}") for n in range(cantidad)]

    def pedir(cabecera):
        with TestClient(app) as propio:
            return detalles(propio, juego_id, cabecera)

    with ThreadPoolExecutor(max_workers=cantidad) as pool:
        return list(pool.map(pedir, cabeceras))


def test_si_otra_descarga_tarda_demasiado_responde_409_sin_contar_para_el_limite(
    db, juego, ra, monkeypatch
):
    monkeypatch.setattr(game_details, "LOCK_TIMEOUT_SECONDS", 0.3)
    ra.demora = 1.5  # la descarga del primero dura más que la espera del segundo
    juego_id = juego.id

    respuestas = lanzar_a_la_vez(juego_id, 2)

    assert sorted(r.status_code for r in respuestas) == [200, 409]
    perdedora = next(r for r in respuestas if r.status_code == 409)
    assert perdedora.json()["detail"] == "Descarga en curso; inténtalo de nuevo en unos segundos."
    assert ra.llamadas == 1
    db.expire_all()
    # Solo contó la descarga que sí se hizo.
    assert db.scalar(select(func.sum(DetailsUsage.requests))) == 1
    assert db.get(Game, juego_id).details_fetched_at is not None
    # La base sigue usable y quien reintenta encuentra los detalles ya guardados.
    with TestClient(app) as cliente:
        assert detalles(cliente, juego_id, sesion(cliente, "tarde")).status_code == 200
    assert ra.llamadas == 1


def test_si_la_primera_descarga_falla_las_demas_no_hacen_cada_una_su_llamada_larga(
    db, juego, ra, monkeypatch
):
    """Con la primera descarga lenta y fallida, las que esperan agotan el bloqueo y reciben 409.

    Si el bloqueo se libera a tiempo, las que esperaban entran de una en una y cada una hace una
    llamada propia (corta). Aquí la espera máxima es menor que la descarga fallida, así que solo
    se hacen los 2 intentos de la primera.
    """
    monkeypatch.setattr(game_details, "LOCK_TIMEOUT_SECONDS", 0.5)
    ra.estado = 500
    ra.demora = 0.6  # 2 intentos de 0,6 s: el bloqueo dura más que la espera de las demás
    juego_id = juego.id

    respuestas = lanzar_a_la_vez(juego_id, 4)

    assert sorted(r.status_code for r in respuestas) == [409, 409, 409, 502]
    assert ra.llamadas == 2


def test_solo_el_bloqueo_no_disponible_se_convierte_en_409(db, juego):
    """Cualquier otro error de la base de datos no se confunde con una descarga en curso."""

    class Origen(Exception):
        sqlstate = "40001"

    def falla(*args, **kwargs):
        raise OperationalError("SELECT", {}, Origen())

    db.scalar = falla
    with pytest.raises(OperationalError):
        game_details._lock_game(db, juego.id)
