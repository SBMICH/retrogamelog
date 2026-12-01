"""DATABASE_URL con el esquema que entrega Render (`postgresql://`): se convierte al de psycopg 3."""

import os

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.core.config import get_settings, normalize_database_url

RESTO = "usuario:clave-con-%40@dpg-abc123-a.frankfurt-postgres.render.com:5432/retrogamelog"


@pytest.mark.parametrize("esquema", ["postgresql://", "postgres://"])
def test_los_esquemas_de_render_pasan_a_psycopg(monkeypatch, esquema):
    monkeypatch.setenv("DATABASE_URL", f"{esquema}{RESTO}")

    assert get_settings().database_url == f"postgresql+psycopg://{RESTO}"


def test_postgresql_psycopg_no_cambia(monkeypatch):
    url = f"postgresql+psycopg://{RESTO}"
    monkeypatch.setenv("DATABASE_URL", url)

    assert get_settings().database_url == url


@pytest.mark.parametrize("esquema", ["postgresql://", "postgres://"])
def test_los_parametros_se_conservan(monkeypatch, esquema):
    consulta = "?sslmode=require&application_name=rgl&connect_timeout=10"
    monkeypatch.setenv("DATABASE_URL", f"{esquema}{RESTO}{consulta}")

    url = get_settings().database_url

    assert url == f"postgresql+psycopg://{RESTO}{consulta}"
    assert make_url(url).query == {
        "sslmode": "require",
        "application_name": "rgl",
        "connect_timeout": "10",
    }


@pytest.mark.parametrize("esquema", ["postgresql://", "postgres://"])
def test_sqlalchemy_elige_psycopg_3_con_la_url_convertida(monkeypatch, esquema):
    # La URL sin convertir se asociaría a psycopg2, que no está instalado.
    monkeypatch.setenv("DATABASE_URL", f"{esquema}{RESTO}")

    assert make_url(get_settings().database_url).get_dialect().driver == "psycopg"


@pytest.mark.parametrize("esquema", ["postgresql", "postgres"])
def test_se_conecta_de_verdad_con_el_esquema_de_render(monkeypatch, esquema):
    # Lo que hacen Alembic, la sesión y el importador: create_engine(get_settings().database_url).
    de_pruebas = os.environ["DATABASE_URL"].replace("postgresql+psycopg://", f"{esquema}://", 1)
    monkeypatch.setenv("DATABASE_URL", de_pruebas)

    motor = create_engine(get_settings().database_url)
    try:
        with motor.connect() as conexion:
            assert conexion.execute(text("SELECT 1")).scalar() == 1
    finally:
        motor.dispose()


@pytest.mark.parametrize("esquema", ["POSTGRESQL://", "Postgres://", "PostgreSQL://", "POSTGRES://"])
def test_el_esquema_se_reconoce_sin_distinguir_mayusculas(esquema):
    assert normalize_database_url(f"{esquema}{RESTO}") == f"postgresql+psycopg://{RESTO}"


@pytest.mark.parametrize("sobra", [" ", "\n", "  \r\n", "\t"])
def test_los_espacios_de_los_extremos_se_quitan(monkeypatch, sobra):
    monkeypatch.setenv("DATABASE_URL", f"{sobra}postgresql://{RESTO}?sslmode=require{sobra}")

    assert get_settings().database_url == f"postgresql+psycopg://{RESTO}?sslmode=require"


def test_psycopg2_y_otros_controladores_no_se_tocan():
    for url in (f"postgresql+psycopg2://{RESTO}", f"postgresql+psycopg://{RESTO}"):
        assert normalize_database_url(url) == url


def test_otro_esquema_no_se_toca():
    assert normalize_database_url("sqlite:///x.db") == "sqlite:///x.db"
    # Solo se cambia el esquema del principio, nunca texto parecido dentro de la URL.
    url = "postgresql+psycopg://u:postgres://@h/db"
    assert normalize_database_url(url) == url


def test_la_url_no_sale_en_el_repr_ni_en_el_error(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"postgresql://{RESTO}")
    assert "clave-con" not in repr(get_settings())

    monkeypatch.delenv("DATABASE_URL")
    with pytest.raises(RuntimeError) as error:
        get_settings()
    assert "clave-con" not in str(error.value)
