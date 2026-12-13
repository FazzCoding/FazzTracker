"""Add user timezone, habit schedule_days, and habit archiving columns.

Revision ID: 0003_habit_rules_and_timezone
Revises: 0002_add_user_theme
Create Date: 2026-12-13 22:18:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_habit_rules_and_timezone"
down_revision: Union[str, Sequence[str], None] = "0002_add_user_theme"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    user_columns = {col["name"] for col in inspector.get_columns("users")}
    if "timezone" not in user_columns:
        with op.batch_alter_table("users") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "timezone",
                    sa.String(length=64),
                    nullable=False,
                    server_default="Asia/Jakarta",
                )
            )

    habit_columns = {col["name"] for col in inspector.get_columns("habits")}
    with op.batch_alter_table("habits") as batch_op:
        if "schedule_days" not in habit_columns:
            batch_op.add_column(
                sa.Column(
                    "schedule_days",
                    sa.String(length=20),
                    nullable=False,
                    server_default="0,1,2,3,4,5,6",
                )
            )
        if "is_archived" not in habit_columns:
            batch_op.add_column(
                sa.Column(
                    "is_archived",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                )
            )
        if "archived_at" not in habit_columns:
            batch_op.add_column(
                sa.Column(
                    "archived_at",
                    sa.Date(),
                    nullable=True,
                )
            )

    # Backfill legacy soft-deleted habits (is_active = false) into is_archived = true.
    op.execute(
        sa.text("UPDATE habits SET is_archived = TRUE WHERE is_active = FALSE AND is_archived = FALSE")
    )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    habit_columns = {col["name"] for col in inspector.get_columns("habits")}
    with op.batch_alter_table("habits") as batch_op:
        if "archived_at" in habit_columns:
            batch_op.drop_column("archived_at")
        if "is_archived" in habit_columns:
            batch_op.drop_column("is_archived")
        if "schedule_days" in habit_columns:
            batch_op.drop_column("schedule_days")

    user_columns = {col["name"] for col in inspector.get_columns("users")}
    if "timezone" in user_columns:
        with op.batch_alter_table("users") as batch_op:
            batch_op.drop_column("timezone")
