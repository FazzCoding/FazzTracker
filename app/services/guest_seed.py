from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.config import settings
from app.models import Habit, HabitLog, User
from app.services.timezone_utils import get_user_today

DEMO_HABITS: list[tuple[str, str, str]] = [
    ("Deep Work 2 Jam", "Focus", "0,1,2,3,4"),
    ("Latihan Coding", "Focus", "0,1,2,3,4,5,6"),
    ("Olahraga 30 Menit", "Wellness", "0,2,4,5"),
    ("Minum 2L Air", "Wellness", "0,1,2,3,4,5,6"),
    ("Baca 10 Halaman", "Daily", "0,1,2,3,4,5,6"),
    ("Tidur Sebelum 23.00", "Wellness", "0,1,2,3,4,5,6"),
]

# Maps days_ago -> indices of completed DEMO_HABITS so visitors see full, partial,
# and active multi-day streak patterns across the current week and month.
DEMO_COMPLETION_PATTERN: dict[int, tuple[int, ...]] = {
    0: (0, 1, 3, 4),
    1: (0, 1, 2, 3, 4, 5),
    2: (0, 1, 2, 3, 4, 5),
    3: (0, 1, 3, 4, 5),
    4: (0, 1, 2, 3, 4, 5),
    5: (1, 3, 4),
    7: (0, 1, 2, 3, 4, 5),
    8: (0, 2, 3, 4),
    9: (0, 1, 3, 5),
    10: (0, 1, 2, 3, 4, 5),
    11: (1, 2, 3),
    13: (0, 1, 2, 3, 4, 5),
    14: (0, 3, 4, 5),
}


def ensure_guest_demo_user(db: Session) -> User:
    guest_user = (
        db.query(User)
        .filter(User.email == settings.guest_user_email)
        .first()
    )
    if guest_user is None:
        guest_user = User(
            email=settings.guest_user_email,
            name=settings.guest_user_name,
            auth_provider="guest",
            theme="ios_dark",
        )
        db.add(guest_user)
        db.commit()
        db.refresh(guest_user)

    active_habits = (
        db.query(Habit)
        .filter(
            Habit.user_id == guest_user.id,
            Habit.is_archived.is_(False),
            Habit.is_active.is_(True),
        )
        .order_by(Habit.id.asc())
        .all()
    )

    if not active_habits:
        for habit_name, category_label, schedule_csv in DEMO_HABITS:
            created_habit = Habit(
                user_id=guest_user.id,
                name=habit_name,
                category=category_label,
                schedule_days=schedule_csv,
                is_active=True,
                is_archived=False,
            )
            db.add(created_habit)
        db.commit()
        active_habits = (
            db.query(Habit)
            .filter(
                Habit.user_id == guest_user.id,
                Habit.is_archived.is_(False),
                Habit.is_active.is_(True),
            )
            .order_by(Habit.id.asc())
            .all()
        )

    today = get_user_today(guest_user.timezone)
    recent_window_start = today - timedelta(days=7)
    has_recent_logs = (
        db.query(HabitLog.id)
        .filter(
            HabitLog.user_id == guest_user.id,
            HabitLog.log_date >= recent_window_start,
        )
        .first()
        is not None
    )

    if not has_recent_logs and active_habits:
        existing_dates_and_habits = {
            (row[0], row[1])
            for row in db.query(HabitLog.habit_id, HabitLog.log_date)
            .filter(
                HabitLog.user_id == guest_user.id,
                HabitLog.log_date >= today - timedelta(days=15),
            )
            .all()
        }

        for days_ago, habit_indices in DEMO_COMPLETION_PATTERN.items():
            target_date = today - timedelta(days=days_ago)
            for habit_index in habit_indices:
                if habit_index >= len(active_habits):
                    continue
                target_habit = active_habits[habit_index]
                if (target_habit.id, target_date) in existing_dates_and_habits:
                    continue

                sample_note = None
                sample_link = None
                if days_ago == 0 and habit_index == 1:
                    sample_note = "Implemented JWT authentication and Alembic migrations."
                    sample_link = "https://fastapi.tiangolo.com/tutorial/security/"
                elif days_ago == 0 and habit_index == 0:
                    sample_note = "Morning architecture review block completed."

                db.add(
                    HabitLog(
                        user_id=guest_user.id,
                        habit_id=target_habit.id,
                        log_date=target_date,
                        completed=True,
                        note=sample_note,
                        doc_link=sample_link,
                    )
                )
        db.commit()

    return guest_user
