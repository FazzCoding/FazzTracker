"""Phase 1 baseline schema for users, habits, and habit_logs.

Revision ID: 0001_phase1_baseline
Revises:
Create Date: 2026-12-13 19:30:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_phase1_baseline"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    existing_tables = set(sa.inspect(bind).get_table_names())

    if "users" not in existing_tables:
        op.create_table(
            "users",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("email", sa.String(length=255), nullable=False),
            sa.Column("name", sa.String(length=120), nullable=False),
            sa.Column("auth_provider", sa.String(length=50), nullable=False),
            sa.Column("password_hash", sa.String(length=255), nullable=True),
            sa.Column("google_sub", sa.String(length=255), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("google_sub"),
        )
        op.create_index(op.f("ix_users_email"), "users", ["email"], unique=True)
        op.create_index(op.f("ix_users_id"), "users", ["id"], unique=False)

    if "habits" not in existing_tables:
        op.create_table(
            "habits",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=160), nullable=False),
            sa.Column("category", sa.String(length=80), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index(op.f("ix_habits_id"), "habits", ["id"], unique=False)
        op.create_index(op.f("ix_habits_user_id"), "habits", ["user_id"], unique=False)

    if "habit_logs" not in existing_tables:
        op.create_table(
            "habit_logs",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("habit_id", sa.Integer(), nullable=False),
            sa.Column("log_date", sa.Date(), nullable=False),
            sa.Column("completed", sa.Boolean(), nullable=False),
            sa.Column("doc_link", sa.String(length=500), nullable=True),
            sa.Column("note", sa.Text(), nullable=True),
            sa.ForeignKeyConstraint(["habit_id"], ["habits.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("habit_id", "log_date", name="uq_habit_log_habit_date"),
        )
        op.create_index(op.f("ix_habit_logs_habit_id"), "habit_logs", ["habit_id"], unique=False)
        op.create_index(op.f("ix_habit_logs_id"), "habit_logs", ["id"], unique=False)
        op.create_index(op.f("ix_habit_logs_log_date"), "habit_logs", ["log_date"], unique=False)
        op.create_index(op.f("ix_habit_logs_user_id"), "habit_logs", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_habit_logs_user_id"), table_name="habit_logs")
    op.drop_index(op.f("ix_habit_logs_log_date"), table_name="habit_logs")
    op.drop_index(op.f("ix_habit_logs_id"), table_name="habit_logs")
    op.drop_index(op.f("ix_habit_logs_habit_id"), table_name="habit_logs")
    op.drop_table("habit_logs")

    op.drop_index(op.f("ix_habits_user_id"), table_name="habits")
    op.drop_index(op.f("ix_habits_id"), table_name="habits")
    op.drop_table("habits")

    op.drop_index(op.f("ix_users_id"), table_name="users")
    op.drop_index(op.f("ix_users_email"), table_name="users")
    op.drop_table("users")
