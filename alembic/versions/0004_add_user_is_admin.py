"""Add is_admin boolean column to users table.

Revision ID: 0004_add_user_is_admin
Revises: 0003_habit_rules_and_timezone
Create Date: 2026-12-14 22:35:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0004_add_user_is_admin"
down_revision: Union[str, Sequence[str], None] = "0003_habit_rules_and_timezone"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    user_columns = {col["name"] for col in inspector.get_columns("users")}

    if "is_admin" not in user_columns:
        with op.batch_alter_table("users") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "is_admin",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                )
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    user_columns = {col["name"] for col in inspector.get_columns("users")}

    if "is_admin" in user_columns:
        with op.batch_alter_table("users") as batch_op:
            batch_op.drop_column("is_admin")
