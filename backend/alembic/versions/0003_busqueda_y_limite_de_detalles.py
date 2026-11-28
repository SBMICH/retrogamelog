"""búsqueda de juegos sin acentos y límite de descargas de detalles

Revision ID: 0003
Revises: 0002

Las extensiones pg_trgm y unaccent se crean si faltan, pero el downgrade NO las borra: pueden
existir de antes o ser de un administrador. Solo se revierte lo que esta migración crea.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA public")
    op.execute("CREATE EXTENSION IF NOT EXISTS unaccent SCHEMA public")
    # unaccent() no es IMMUTABLE y por eso no se puede usar en un índice. Esta función lo envuelve
    # con el diccionario fijo, que es lo que permite indexar la expresión.
    op.execute(
        """
        CREATE FUNCTION public.rgl_unaccent(text) RETURNS text
        LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
        AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$
        """
    )
    op.execute(
        "CREATE INDEX ix_games_title_search ON games "
        "USING gin (public.rgl_unaccent(lower(title)) public.gin_trgm_ops)"
    )
    op.create_table(
        "details_usage",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("window_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("requests", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_details_usage_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_details_usage")),
    )


def downgrade() -> None:
    op.drop_table("details_usage")
    op.execute("DROP INDEX ix_games_title_search")
    op.execute("DROP FUNCTION public.rgl_unaccent(text)")
