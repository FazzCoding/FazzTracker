"""Add day_cutoff_hour column to users for custom day rollover.

Revision ID: 0006_add_day_cutoff_hour
Revises: 0005_routines_counters_skips
Create Date: 2026-12-16 12:25:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0006_add_day_cutoff_hour"
down_revision: Union[str, Sequence[str], None] = "0005_routines_counters_skips"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    user_columns = {col["name"] for col in inspector.get_columns("users")}
    with op.batch_alter_table("users") as batch_op:
        if "day_cutoff_hour" not in user_columns:
            batch_op.add_column(
                sa.Column(
                    "day_cutoff_hour",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                )
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    user_columns = {col["name"] for col in inspector.get_columns("users")}
    with op.batch_alter_table("users") as batch_op:
        if "day_cutoff_hour" in user_columns:
            batch_op.drop_column("day_cutoff_hour")
