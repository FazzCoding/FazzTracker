from datetime import timedelta
from typing import Optional

from sqlalchemy.orm import Session

from app.config import settings
from app.models import DailyCheckin, Habit, HabitLog, User
from app.services.analytics import parse_schedule_weekdays
from app.services.timezone_utils import get_user_today

# Tuple schema: (name, category, schedule_days, routine_group, sort_order, target_value, target_unit)
DEMO_HABITS: list[tuple[str, str, str, str, int, int, Optional[str]]] = [
    ("Minum Air", "Wellness", "0,1,2,3,4,5,6", "morning", 0, 8, "gelas"),
    ("Olahraga 30 Menit", "Wellness", "0,2,4,5", "morning", 1, 1, None),
    ("Deep Work 2 Jam", "Focus", "0,1,2,3,4", "afternoon", 2, 1, None),
    ("Latihan Coding", "Focus", "0,1,2,3,4,5,6", "afternoon", 3, 1, None),
    ("Baca Buku", "Daily", "0,1,2,3,4,5,6", "evening", 4, 10, "halaman"),
    ("Tidur Sebelum 23.00", "Wellness", "0,1,2,3,4,5,6", "evening", 5, 1, None),
]

# Maps days_ago -> indices of completed DEMO_HABITS (filtered by each habit's schedule_days).
DEMO_COMPLETION_PATTERN: dict[int, tuple[int, ...]] = {
    0: (1, 2, 3, 4),
    1: (0, 1, 2, 3, 4, 5),
    2: (0, 1, 2, 3, 4, 5),
    3: (0, 2, 3, 4, 5),
    4: (0, 1, 2, 3, 4, 5),
    5: (0, 3, 4),
    7: (0, 1, 2, 3, 4, 5),
    8: (0, 1, 3, 4),
    9: (0, 2, 3, 5),
    10: (0, 1, 2, 3, 4, 5),
    11: (1, 3, 4),
    13: (0, 1, 2, 3, 4, 5),
    14: (0, 3, 4, 5),
}

# Maps days_ago -> (mood 1..5, energy 1..5)
DEMO_CHECKIN_PATTERN: dict[int, tuple[int, int]] = {
    0: (4, 4),
    1: (5, 4),
    2: (4, 5),
    3: (3, 3),
    4: (5, 5),
    5: (4, 3),
    7: (4, 4),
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
            is_admin=False,
        )
        db.add(guest_user)
        db.commit()
        db.refresh(guest_user)
    elif guest_user.is_admin:
        guest_user.is_admin = False
        db.commit()
        db.refresh(guest_user)

    active_habits = (
        db.query(Habit)
        .filter(
            Habit.user_id == guest_user.id,
            Habit.is_archived.is_(False),
            Habit.is_active.is_(True),
        )
        .order_by(Habit.sort_order.asc(), Habit.id.asc())
        .all()
    )

    if not active_habits:
        for (
            habit_name,
            category_label,
            schedule_csv,
            routine_group,
            sort_order,
            target_value,
            target_unit,
        ) in DEMO_HABITS:
            created_habit = Habit(
                user_id=guest_user.id,
                name=habit_name,
                category=category_label,
                routine_group=routine_group,
                sort_order=sort_order,
                target_value=target_value,
                target_unit=target_unit,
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
            .order_by(Habit.sort_order.asc(), Habit.id.asc())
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
        scheduled_weekdays_by_habit = {
            habit.id: parse_schedule_weekdays(habit.schedule_days)
            for habit in active_habits
        }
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
            target_weekday = target_date.weekday()
            for habit_index in habit_indices:
                if habit_index >= len(active_habits):
                    continue
                target_habit = active_habits[habit_index]
                if target_weekday not in scheduled_weekdays_by_habit[target_habit.id]:
                    continue
                if (target_habit.id, target_date) in existing_dates_and_habits:
                    continue

                sample_note = None
                sample_link = None
                if days_ago == 0 and habit_index == 3:
                    sample_note = "Implemented routine groups, counters, and streak freeze."
                    sample_link = "https://fastapi.tiangolo.com/"
                elif days_ago == 0 and habit_index == 2:
                    sample_note = "Afternoon deep work session completed."

                target_val = max(1, target_habit.target_value or 1)
                db.add(
                    HabitLog(
                        user_id=guest_user.id,
                        habit_id=target_habit.id,
                        log_date=target_date,
                        completed=True,
                        progress_value=target_val,
                        is_skipped=False,
                        note=sample_note,
                        doc_link=sample_link,
                    )
                )
                existing_dates_and_habits.add((target_habit.id, target_date))

        # Seed an active partial counter on today for "Minum Air" (6/8 gelas) so visitors can test +/- live.
        first_habit = active_habits[0]
        if (
            first_habit.target_value > 1
            and today.weekday() in scheduled_weekdays_by_habit[first_habit.id]
            and (first_habit.id, today) not in existing_dates_and_habits
        ):
            partial_val = max(1, first_habit.target_value - 2)
            db.add(
                HabitLog(
                    user_id=guest_user.id,
                    habit_id=first_habit.id,
                    log_date=today,
                    completed=False,
                    progress_value=partial_val,
                    is_skipped=False,
                )
            )

        existing_checkin_dates = {
            row[0]
            for row in db.query(DailyCheckin.checkin_date)
            .filter(
                DailyCheckin.user_id == guest_user.id,
                DailyCheckin.checkin_date >= today - timedelta(days=10),
            )
            .all()
        }
        for days_ago, (mood_score, energy_score) in DEMO_CHECKIN_PATTERN.items():
            checkin_day = today - timedelta(days=days_ago)
            if checkin_day in existing_checkin_dates:
                continue
            db.add(
                DailyCheckin(
                    user_id=guest_user.id,
                    checkin_date=checkin_day,
                    mood=mood_score,
                    energy=energy_score,
                )
            )

        db.commit()

    return guest_user


def reset_guest_demo_user(db: Session) -> tuple[User, int, int]:
    existing_guest = (
        db.query(User)
        .filter(User.email == settings.guest_user_email)
        .first()
    )
    if existing_guest is not None:
        db.query(DailyCheckin).filter(DailyCheckin.user_id == existing_guest.id).delete(
            synchronize_session=False
        )
        db.query(HabitLog).filter(HabitLog.user_id == existing_guest.id).delete(
            synchronize_session=False
        )
        db.query(Habit).filter(Habit.user_id == existing_guest.id).delete(
            synchronize_session=False
        )
        existing_guest.name = settings.guest_user_name
        existing_guest.theme = "ios_dark"
        existing_guest.is_admin = False
        db.commit()
        db.expire_all()

    seeded_guest = ensure_guest_demo_user(db)
    habit_count = db.query(Habit).filter(Habit.user_id == seeded_guest.id).count()
    log_count = db.query(HabitLog).filter(HabitLog.user_id == seeded_guest.id).count()
    return seeded_guest, habit_count, log_count
