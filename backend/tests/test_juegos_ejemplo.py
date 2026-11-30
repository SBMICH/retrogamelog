"""Datos de ejemplo inventados: carga idempotente, solo contra una base local."""

import os
import subprocess
import sys
from pathlib import Path

import pytest
from catalog_fakes import client, ra, sesion, sin_red  # noqa: F401
from sqlalchemy import func, select

from app.models import Game, GameGenre, Genre, Platform
from app.seeds import example_games
from app.seeds.example_games import GAMES, PLATFORMS, load_example_games, refusal_reason

BACKEND_DIR = Path(__file__).resolve().parent.parent
ENTORNO_LOCAL = {
    "APP_ENV": "development",
    "DATABASE_URL": "postgresql+psycopg://u:p@127.0.0.1:5432/retrogamelog",
}


def contar(db, modelo):
    return db.scalar(select(func.count()).select_from(modelo))


def test_carga_y_es_idempotente(db):
    primera = load_example_games(db)
    db.commit()
    assert (primera.new_platforms, primera.new_games, primera.existing_games) == (
        len(PLATFORMS),
        len(GAMES),
        0,
    )
    segunda = load_example_games(db)
    db.commit()
    assert (segunda.new_platforms, segunda.new_genres, segunda.new_games) == (0, 0, 0)
    assert segunda.existing_games == len(GAMES)
    assert contar(db, Game) == len(GAMES) and contar(db, Platform) == len(PLATFORMS)
    assert contar(db, GameGenre) == sum(1 for juego in GAMES if juego[5])


def test_todo_lleva_la_fuente_ejemplo_y_sirve_para_probar_filtros(db):
    load_example_games(db)
    db.commit()
    assert set(db.scalars(select(Game.source))) == {"ejemplo"}
    assert set(db.scalars(select(Platform.source))) == {"ejemplo"}
    assert db.scalar(select(func.count()).where(Game.release_year.is_not(None))) > 5
    assert contar(db, Genre) >= 4
    # Hay juegos con y sin detalles descargados.
    assert db.scalar(select(func.count()).where(Game.details_fetched_at.is_(None))) >= 1
    assert db.scalar(select(func.count()).where(Game.details_fetched_at.is_not(None))) >= 1


def test_no_pisa_lo_que_ya_existe(db):
    load_example_games(db)
    db.commit()
    juego = db.scalars(select(Game).where(Game.external_id == "1")).one()
    juego.title = "Cambiado a mano"
    db.commit()
    load_example_games(db)
    db.commit()
    db.refresh(juego)
    assert juego.title == "Cambiado a mano"


def test_los_juegos_de_ejemplo_nunca_llaman_a_retroachievements(db, client, ra):
    load_example_games(db)
    db.commit()
    sin_detalles = db.scalars(select(Game).where(Game.details_fetched_at.is_(None))).first()
    cabeceras = sesion(client)
    respuesta = client.post(f"/api/v1/games/{sin_detalles.id}/details", headers=cabeceras)
    assert respuesta.status_code == 200
    assert ra.llamadas == 0


@pytest.mark.parametrize(
    "cambios",
    [
        {"DATABASE_URL": "postgresql+psycopg://u:p@db.ejemplo.com:5432/x"},
        {"DATABASE_URL": "postgresql+psycopg://u:p@127.0.0.1/x?host=db.ejemplo.com"},
        {"DATABASE_URL": "no es una url"},
        {"APP_ENV": "production"},
        {"APP_ENV": None},
        {"RENDER": "true"},
        {"PGHOSTADDR": "10.0.0.5"},
    ],
)
def test_se_niega_fuera_de_un_entorno_local(cambios):
    entorno = {**ENTORNO_LOCAL, **cambios}
    entorno = {clave: valor for clave, valor in entorno.items() if valor is not None}
    assert refusal_reason(entorno) is not None


def test_acepta_un_entorno_local():
    assert refusal_reason(ENTORNO_LOCAL) is None
    assert refusal_reason({**ENTORNO_LOCAL, "DATABASE_URL": ENTORNO_LOCAL["DATABASE_URL"].replace("127.0.0.1", "localhost")}) is None


def test_el_comando_se_niega_y_no_toca_la_base(db):
    entorno = {**os.environ, "APP_ENV": "development"}
    entorno["DATABASE_URL"] = "postgresql+psycopg://test:test@db.ejemplo.com:5432/test"
    resultado = subprocess.run(
        [sys.executable, "-m", "app.seeds.example_games"],
        check=False,
        cwd=BACKEND_DIR,
        env=entorno,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert resultado.returncode == 2
    assert "No se cargaron los datos" in resultado.stderr
    assert contar(db, Game) == 0


def test_el_comando_carga_contra_la_base_local(db):
    entorno = {**os.environ, "APP_ENV": "development", "PYTHONIOENCODING": "utf-8"}
    for _ in range(2):
        resultado = subprocess.run(
            [sys.executable, "-m", "app.seeds.example_games"],
            check=False,
            cwd=BACKEND_DIR,
            env=entorno,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=60,
        )
        assert resultado.returncode == 0, resultado.stderr
    assert contar(db, Game) == len(GAMES)
    assert "ya existían" in resultado.stdout


def test_los_datos_no_mencionan_roms():
    texto = " ".join(str(campo) for fila in [*PLATFORMS, *GAMES] for campo in fila).lower()
    assert "rom" not in texto.split() and "http" not in texto
    assert example_games.SOURCE == "ejemplo"
