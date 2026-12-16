from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import DailyCheckin, Habit, HabitLog, User
from app.services.analytics import (
    HabitScheduleRule,
    calculate_habit_heatmap_84d,
    calculate_scheduled_daily_tally,
    calculate_streaks,
    parse_schedule_weekdays,
)
from app.services.timezone_utils import get_user_today


def test_flexible_schedule_days_due_math() -> None:
    # Mon/Wed/Fri = 0, 2, 4
    rule = HabitScheduleRule(
        habit_id=1,
        schedule_weekdays=parse_schedule_weekdays("0,2,4"),
        effective_start_date=date(2026, 6, 1),
    )
    mon = date(2026, 6, 1)  # Monday
    tue = date(2026, 6, 2)  # Tuesday (rest day)

    done_mon, due_mon, pct_mon, status_mon = calculate_scheduled_daily_tally(
        [rule], mon, {1}, reference_today=tue
    )
    assert (done_mon, due_mon, pct_mon, status_mon) == (1, 1, 100.0, "full")

    done_tue, due_tue, pct_tue, status_tue = calculate_scheduled_daily_tally(
        [rule], tue, set(), reference_today=tue
    )
    assert (done_tue, due_tue, pct_tue, status_tue) == (0, 0, 0.0, "none")


def test_rest_day_and_excused_skip_preserve_streak_without_inflating() -> None:
    # Scheduled Mon/Wed/Fri (0,2,4); Tue/Thu are rest days, Wed is excused skip.
    rule = HabitScheduleRule(
        habit_id=10,
        schedule_weekdays=frozenset({0, 2, 4}),
        effective_start_date=date(2026, 6, 1),
    )
    mon = date(2026, 6, 1)
    wed = date(2026, 6, 3)
    fri = date(2026, 6, 5)

    completed_by_date = {mon: {10}, fri: {10}}
    skipped_by_date = {wed: {10}}

    current_streak, longest_streak = calculate_streaks(
        [rule],
        completed_by_date,
        reference_date=fri,
        skipped_by_date=skipped_by_date,
    )
    # Mon (+1) -> Tue rest -> Wed skipped (frozen, not incremented) -> Thu rest -> Fri (+1) = 2
    assert current_streak == 2
    assert longest_streak == 2

    # Without the skip on Wed, missed scheduled day resets streak so Fri is only 1.
    cur_no_skip, best_no_skip = calculate_streaks(
        [rule],
        completed_by_date,
        reference_date=fri,
        skipped_by_date={},
    )
    assert cur_no_skip == 1
    assert best_no_skip == 1


def test_counter_auto_completion_and_partial_heatmap(
    client: TestClient,
    regular_headers: dict[str, str],
) -> None:
    create_resp = client.post(
        "/api/habits",
        headers=regular_headers,
        json={
            "name": "Drink Water",
            "category": "Health",
            "routine_group": "morning",
            "target_value": 4,
            "target_unit": "glasses",
            "schedule_days": [0, 1, 2, 3, 4, 5, 6],
        },
    )
    assert create_resp.status_code == 201
    habit_id = create_resp.json()["id"]
    today_iso = get_user_today("UTC").isoformat()

    # Partial progress: 2/4 -> completed must stay False
    partial_resp = client.put(
        "/api/logs",
        headers=regular_headers,
        json={"habit_id": habit_id, "log_date": today_iso, "progress_value": 2},
    )
    assert partial_resp.status_code == 200
    assert partial_resp.json()["log"]["completed"] is False
    assert partial_resp.json()["log"]["progress_value"] == 2

    # Check heatmap shows 'partial' for today
    insights_partial = client.get("/api/insights", headers=regular_headers)
    assert insights_partial.status_code == 200
    habit_entry = insights_partial.json()["habits"][0]
    today_cell = next(c for c in habit_entry["heatmap"] if c["date"] == today_iso)
    assert today_cell["status"] == "partial"
    assert today_cell["progress_value"] == 2

    # Reach target: 4/4 -> auto-completes
    done_resp = client.put(
        "/api/logs",
        headers=regular_headers,
        json={"habit_id": habit_id, "log_date": today_iso, "progress_value": 4},
    )
    assert done_resp.status_code == 200
    assert done_resp.json()["log"]["completed"] is True


def test_archived_habit_history_retained_and_insights_metrics(
    client: TestClient,
    db_session: Session,
    regular_user: User,
    regular_headers: dict[str, str],
) -> None:
    today = get_user_today("UTC")
    yesterday = today - timedelta(days=1)
    two_days_ago = today - timedelta(days=2)

    active_habit = Habit(
        user_id=regular_user.id,
        name="Deep Work",
        category="Focus",
        routine_group="morning",
        target_value=1,
        schedule_days="0,1,2,3,4,5,6",
        created_at=datetime.combine(two_days_ago, datetime.min.time(), tzinfo=timezone.utc),
    )
    archived_habit = Habit(
        user_id=regular_user.id,
        name="Old Habit",
        category="Archive",
        routine_group="evening",
        target_value=1,
        schedule_days="0,1,2,3,4,5,6",
        is_active=False,
        is_archived=True,
        archived_at=today,
        created_at=datetime.combine(two_days_ago, datetime.min.time(), tzinfo=timezone.utc),
    )
    db_session.add_all([active_habit, archived_habit])
    db_session.commit()
    db_session.refresh(active_habit)
    db_session.refresh(archived_habit)

    db_session.add_all(
        [
            HabitLog(
                user_id=regular_user.id,
                habit_id=active_habit.id,
                log_date=two_days_ago,
                completed=True,
                progress_value=1,
            ),
            HabitLog(
                user_id=regular_user.id,
                habit_id=active_habit.id,
                log_date=yesterday,
                completed=False,
                is_skipped=True,
                progress_value=0,
            ),
            HabitLog(
                user_id=regular_user.id,
                habit_id=active_habit.id,
                log_date=today,
                completed=True,
                progress_value=1,
            ),
            HabitLog(
                user_id=regular_user.id,
                habit_id=archived_habit.id,
                log_date=yesterday,
                completed=True,
                progress_value=1,
            ),
            DailyCheckin(
                user_id=regular_user.id,
                checkin_date=today,
                mood=4,
                energy=5,
            ),
        ]
    )
    db_session.commit()

    resp = client.get(
        f"/api/insights?year={today.year}&month={today.month}",
        headers=regular_headers,
    )
    assert resp.status_code == 200
    payload = resp.json()

    assert payload["summary"]["total_completed_all_time"] == 3
    assert payload["summary"]["current_streak"] >= 2
    assert payload["summary"]["month_avg_mood"] == 4.0
    assert payload["summary"]["month_avg_energy"] == 5.0
    assert len(payload["weekday_productivity"]) == 7
    assert payload["summary"]["best_weekday"] in {"Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"}

    by_id = {item["habit_id"]: item for item in payload["habits"]}
    assert active_habit.id in by_id
    assert len(by_id[active_habit.id]["heatmap"]) == 84

    # If yesterday is in the same month, archived habit's historical due/completed entry is retained.
    if yesterday.month == today.month:
        assert archived_habit.id in by_id
        assert by_id[archived_habit.id]["completed"] == 1
        assert by_id[archived_habit.id]["is_archived"] is True


def test_heatmap_84d_has_future_and_rest_cells() -> None:
    ref_wed = date(2026, 6, 3)  # Wednesday -> Thu..Sun are future
    rule = HabitScheduleRule(
        habit_id=5,
        schedule_weekdays=frozenset({0, 2, 4}),
        effective_start_date=date(2026, 3, 1),
    )
    cells = calculate_habit_heatmap_84d(
        rule,
        log_by_date={ref_wed: (True, False, 1)},
        target_value=1,
        reference_today=ref_wed,
    )
    assert len(cells) == 84
    statuses = {c["status"] for c in cells}
    assert "done" in statuses
    assert "future" in statuses
    assert "rest" in statuses
    assert "missed" in statuses
