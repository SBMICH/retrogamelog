"""Ayudas compartidas por los tests del registro y del historial (no contiene tests)."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.session import engine
from app.main import app

REGISTRO_JUEGOS = "/api/v1/me/games"
HISTORIAL = "/api/v1/me/log"


def agregar(client, cabeceras, juego_id, status="backlog", **campos):
    return client.post(
        REGISTRO_JUEGOS,
        json={"game_id": juego_id, "status": status, **campos},
        headers=cabeceras,
    )


def agregado(client, cabeceras, juego_id, status="backlog", **campos) -> dict:
    """Agrega un juego, comprueba el 201 y devuelve el detalle."""
    respuesta = agregar(client, cabeceras, juego_id, status, **campos)
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()


def detalle(client, cabeceras, registro_id):
    return client.get(f"{REGISTRO_JUEGOS}/{registro_id}", headers=cabeceras)


def cambiar(client, cabeceras, registro_id, **campos):
    return client.patch(f"{REGISTRO_JUEGOS}/{registro_id}", json=campos, headers=cabeceras)


def entradas(client, cabeceras, registro_id) -> list[tuple[str, str]]:
    """El historial del juego como lista de (tipo, fecha), de la más reciente a la más antigua."""
    cuerpo = detalle(client, cabeceras, registro_id).json()
    return [(e["kind"], e["entry_date"]) for e in cuerpo["log"]]


@pytest.fixture
def borrar_tras_el_commit(monkeypatch):
    """Simula la carrera "otro borra el juego justo después del commit de la petición".

    Devuelve una función para armarla: el siguiente commit de una sesión se ejecuta y, acto
    seguido, otra conexión borra todos los juegos de los registros (y con ellos su historial).
    """
    estado = {"armado": False}
    original = Session.commit

    def commit(self):
        original(self)
        if estado["armado"]:
            estado["armado"] = False
            with engine.begin() as conexion:
                conexion.execute(text("DELETE FROM user_games"))

    monkeypatch.setattr(Session, "commit", commit)

    def armar():
        estado["armado"] = True

    return armar


def a_la_vez(tareas):
    """Ejecuta las funciones (cada una recibe su propio cliente) arrancando todas a la vez."""
    barrera = Barrier(len(tareas))

    def correr(tarea):
        with TestClient(app) as propio:
            barrera.wait()
            return tarea(propio)

    with ThreadPoolExecutor(max_workers=len(tareas)) as pool:
        return list(pool.map(correr, tareas))
