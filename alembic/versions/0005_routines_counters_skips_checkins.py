"""Add routine groups, quantitative counters, excused skips, and daily check-ins.

Revision ID: 0005_routines_counters_skips
Revises: 0004_add_user_is_admin
Create Date: 2026-12-15 21:55:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0005_routines_counters_skips"
down_revision: Union[str, Sequence[str], None] = "0004_add_user_is_admin"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    habit_columns = {col["name"] for col in inspector.get_columns("habits")}
    with op.batch_alter_table("habits") as batch_op:
        if "routine_group" not in habit_columns:
            batch_op.add_column(
                sa.Column(
                    "routine_group",
                    sa.String(length=20),
                    nullable=False,
                    server_default="anytime",
                )
            )
        if "sort_order" not in habit_columns:
            batch_op.add_column(
                sa.Column(
                    "sort_order",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                )
            )
        if "target_value" not in habit_columns:
            batch_op.add_column(
                sa.Column(
                    "target_value",
                    sa.Integer(),
                    nullable=False,
                    server_default="1",
                )
            )
        if "target_unit" not in habit_columns:
            batch_op.add_column(
                sa.Column(
                    "target_unit",
                    sa.String(length=32),
                    nullable=True,
                )
            )

    log_columns = {col["name"] for col in inspector.get_columns("habit_logs")}
    with op.batch_alter_table("habit_logs") as batch_op:
        if "progress_value" not in log_columns:
            batch_op.add_column(
                sa.Column(
                    "progress_value",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                )
            )
        if "is_skipped" not in log_columns:
            batch_op.add_column(
                sa.Column(
                    "is_skipped",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                )
            )

    op.execute(
        sa.text(
            "UPDATE habit_logs SET progress_value = 1 "
            "WHERE completed = TRUE AND progress_value = 0"
        )
    )

    existing_tables = set(inspector.get_table_names())
    if "daily_checkins" not in existing_tables:
        op.create_table(
            "daily_checkins",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column(
                "user_id",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("checkin_date", sa.Date(), nullable=False),
            sa.Column("mood", sa.Integer(), nullable=True),
            sa.Column("energy", sa.Integer(), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("user_id", "checkin_date", name="uq_daily_checkin_user_date"),
        )
        op.create_index("ix_daily_checkins_id", "daily_checkins", ["id"], unique=False)
        op.create_index("ix_daily_checkins_user_id", "daily_checkins", ["user_id"], unique=False)
        op.create_index(
            "ix_daily_checkins_checkin_date",
            "daily_checkins",
            ["checkin_date"],
            unique=False,
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    existing_tables = set(inspector.get_table_names())
    if "daily_checkins" in existing_tables:
        op.drop_index("ix_daily_checkins_checkin_date", table_name="daily_checkins")
        op.drop_index("ix_daily_checkins_user_id", table_name="daily_checkins")
        op.drop_index("ix_daily_checkins_id", table_name="daily_checkins")
        op.drop_table("daily_checkins")

    log_columns = {col["name"] for col in inspector.get_columns("habit_logs")}
    with op.batch_alter_table("habit_logs") as batch_op:
        if "is_skipped" in log_columns:
            batch_op.drop_column("is_skipped")
        if "progress_value" in log_columns:
            batch_op.drop_column("progress_value")

    habit_columns = {col["name"] for col in inspector.get_columns("habits")}
    with op.batch_alter_table("habits") as batch_op:
        if "target_unit" in habit_columns:
            batch_op.drop_column("target_unit")
        if "target_value" in habit_columns:
            batch_op.drop_column("target_value")
        if "sort_order" in habit_columns:
            batch_op.drop_column("sort_order")
        if "routine_group" in habit_columns:
            batch_op.drop_column("routine_group")
