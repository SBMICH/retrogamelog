"""Datos y API simulada para los tests del catálogo. Nada de aquí usa la red."""

import itertools
import threading
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.routes.games import get_details_client_factory
from app.main import app
from app.models import Game, GameGenre, Genre, Platform
from app.services.ra_game import GameDetailsClient
from importer_fakes import FAKE_KEY, sin_red  # noqa: F401  (sin_red es una fixture autouse)

_ids = itertools.count(1000)

REGISTRO = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"


def crear_consola(db, nombre="Consola Uno", source="retroachievements", external_id="7"):
    plataforma = Platform(name=nombre, short_name=nombre[:5], source=source, external_id=external_id)
    db.add(plataforma)
    db.commit()
    return plataforma


def crear_juego(db, titulo, consola, *, año=None, generos=(), **campos):
    campos.setdefault("source", "retroachievements")
    campos.setdefault("external_id", str(next(_ids)))
    juego = Game(platform_id=consola.id, title=titulo, release_year=año, **campos)
    db.add(juego)
    db.flush()
    for nombre in generos:
        genero = db.query(Genre).filter_by(name=nombre).first() or Genre(name=nombre)
        db.add(genero)
        db.flush()
        db.add(GameGenre(game_id=juego.id, genre_id=genero.id))
    db.commit()
    return juego


def sesion(client, usuario="ana"):
    """Registra un usuario y devuelve las cabeceras con su token."""
    correo = f"{usuario}@example.com"
    clave = "retro-llave-42"
    respuesta = client.post(REGISTRO, json={"email": correo, "username": usuario, "password": clave})
    assert respuesta.status_code == 201
    token = client.post(LOGIN, data={"username": correo, "password": clave}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def respuesta_juego(**cambios):
    """Respuesta documentada de API_GetGame (https://api-docs.retroachievements.org/v1/get-game.html)."""
    datos = {
        "Title": "Juego de prueba",
        "GameTitle": "Juego de prueba",
        "ConsoleID": 7,
        "ConsoleName": "Consola Uno",
        "Console": "Consola Uno",
        "ForumTopicID": 112,
        "Flags": 0,
        "GameIcon": "/Images/067895.png",
        "ImageIcon": "/Images/067895.png",
        "ImageTitle": "/Images/054993.png",
        "ImageIngame": "/Images/000010.png",
        "ImageBoxArt": "/Images/051872.png",
        "Publisher": "Nadie",
        "Developer": "Estudio Inventado",
        "Genre": "Platformer",
        "Released": "1992-06-02 00:00:00",
        "ReleasedAtGranularity": "day",
    }
    datos.update(cambios)
    return datos


class FakeGameApi:
    """API_GetGame simulada. Cuenta las llamadas y puede tardar o fallar."""

    def __init__(self, cuerpo=None, estado=200, demora=0.0, cabeceras=None):
        self.cuerpo = respuesta_juego() if cuerpo is None else cuerpo
        self.estado = estado
        self.demora = demora
        self.cabeceras = cabeceras or {}
        self.excepcion: Exception | None = None  # se lanza en lugar de responder
        self.peticiones: list[httpx.Request] = []
        self._cerrojo = threading.Lock()
        self.transport = httpx.MockTransport(self._atender)

    def _atender(self, request: httpx.Request) -> httpx.Response:
        with self._cerrojo:
            self.peticiones.append(request)
        time.sleep(self.demora)
        if self.excepcion is not None:
            raise self.excepcion
        if self.estado != 200:
            return httpx.Response(
                self.estado, text="error del servidor externo", headers=self.cabeceras
            )
        return httpx.Response(200, json=self.cuerpo)

    @property
    def llamadas(self) -> int:
        return len(self.peticiones)


@pytest.fixture
def client(db):
    with TestClient(app) as cliente:
        yield cliente


@pytest.fixture
def ra(monkeypatch):
    """Clave inventada y una API de RetroAchievements simulada conectada a la aplicación."""
    monkeypatch.setenv("RETROACHIEVEMENTS_API_KEY", FAKE_KEY)
    api = FakeGameApi()

    def fabrica(clave):
        return GameDetailsClient(clave, transport=api.transport)

    app.dependency_overrides[get_details_client_factory] = lambda: fabrica
    yield api
    app.dependency_overrides.pop(get_details_client_factory, None)
