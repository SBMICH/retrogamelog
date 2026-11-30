"""índice del historial y límite de inicio de sesión por IP

Revision ID: 0004
Revises: 0003
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0004"
down_revision: Union[str, None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index(
        op.f("ix_log_entries_user_game_id"), "log_entries", ["user_game_id"], unique=False
    )
    op.create_table(
        "login_ip_attempts",
        sa.Column("ip", sa.String(length=64), nullable=False),
        sa.Column("window_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("ip", name=op.f("pk_login_ip_attempts")),
    )


def downgrade() -> None:
    op.drop_table("login_ip_attempts")
    op.drop_index(op.f("ix_log_entries_user_game_id"), table_name="log_entries")
