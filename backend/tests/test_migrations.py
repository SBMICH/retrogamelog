from alembic import command
from sqlalchemy import inspect, text

from app.db.base import Base
from app.db.session import engine
from conftest import alembic_config


def test_migracion_se_aplica_y_se_revierte(schema):
    command.downgrade(alembic_config(), "base")
    assert set(inspect(engine).get_table_names()) <= {"alembic_version"}

    command.upgrade(alembic_config(), "head")
    assert set(Base.metadata.tables) <= set(inspect(engine).get_table_names())
    assert len(Base.metadata.tables) == 13


def test_migracion_0003_se_revierte_y_se_vuelve_a_aplicar(schema):
    def objetos():
        with engine.connect() as conn:
            return {
                "indice": conn.scalar(
                    text("SELECT count(*) FROM pg_indexes WHERE indexname = 'ix_games_title_search'")
                ),
                "funcion": conn.scalar(
                    text(
                        "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace "
                        "WHERE p.proname = 'rgl_unaccent' AND n.nspname = 'public'"
                    )
                ),
                "extensiones": conn.scalar(
                    text("SELECT count(*) FROM pg_extension WHERE extname IN ('pg_trgm', 'unaccent')")
                ),
                "tabla": "details_usage" in inspect(conn).get_table_names(),
            }

    assert objetos() == {"indice": 1, "funcion": 1, "extensiones": 2, "tabla": True}
    command.downgrade(alembic_config(), "0002")
    # Solo se borra lo que crea la migración: las extensiones pueden ser de un administrador.
    assert objetos() == {"indice": 0, "funcion": 0, "extensiones": 2, "tabla": False}
    command.upgrade(alembic_config(), "head")
    assert objetos() == {"indice": 1, "funcion": 1, "extensiones": 2, "tabla": True}
