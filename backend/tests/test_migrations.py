from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from conftest import alembic_config
from sqlalchemy import inspect, text

from app.db.base import Base
from app.db.session import engine


def test_migracion_se_aplica_y_se_revierte(schema):
    command.downgrade(alembic_config(), "base")
    assert set(inspect(engine).get_table_names()) <= {"alembic_version"}

    command.upgrade(alembic_config(), "head")
    assert set(Base.metadata.tables) <= set(inspect(engine).get_table_names())
    assert len(Base.metadata.tables) == 14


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


def test_migracion_0004_se_revierte_y_se_vuelve_a_aplicar(schema):
    def objetos():
        with engine.connect() as conn:
            indices = {i["name"] for i in inspect(conn).get_indexes("log_entries")}
            return {
                "indice": "ix_log_entries_user_game_id" in indices,
                "tabla": "login_ip_attempts" in inspect(conn).get_table_names(),
            }

    assert objetos() == {"indice": True, "tabla": True}
    command.downgrade(alembic_config(), "0003")
    assert objetos() == {"indice": False, "tabla": False}
    command.upgrade(alembic_config(), "head")
    assert objetos() == {"indice": True, "tabla": True}


def test_el_indice_del_historial_esta_declarado_en_el_modelo(schema):
    """Si el modelo no lo declarara, la autogeneración de Alembic querría borrarlo."""
    declarados = {i.name for i in Base.metadata.tables["log_entries"].indexes}
    assert "ix_log_entries_user_game_id" in declarados

    with engine.connect() as conn:
        diferencias = compare_metadata(MigrationContext.configure(conn), Base.metadata)
    # La lista completa trae una diferencia previa y ajena (el índice GIN `ix_games_title_search`,
    # creado con SQL de la migración 0003 y no declarado en el modelo), así que se filtra.
    assert [d for d in diferencias if "log_entries" in str(d) or "login_ip_attempts" in str(d)] == []
