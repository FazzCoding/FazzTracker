"""Add theme preference column to users table.

Revision ID: 0002_add_user_theme
Revises: 0001_phase1_baseline
Create Date: 2026-12-13 19:31:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_add_user_theme"
down_revision: Union[str, Sequence[str], None] = "0001_phase1_baseline"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    existing_columns = {col["name"] for col in sa.inspect(bind).get_columns("users")}

    if "theme" not in existing_columns:
        with op.batch_alter_table("users") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "theme",
                    sa.String(length=40),
                    nullable=False,
                    server_default="ios_dark",
                )
            )


def downgrade() -> None:
    bind = op.get_bind()
    existing_columns = {col["name"] for col in sa.inspect(bind).get_columns("users")}

    if "theme" in existing_columns:
        with op.batch_alter_table("users") as batch_op:
            batch_op.drop_column("theme")
