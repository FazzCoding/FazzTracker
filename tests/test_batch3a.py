from datetime import date, datetime, timezone

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.models import DailyCheckin, Habit, HabitLog, User
from app.routers import calendar as calendar_router
from app.services.rate_limit import auth_rate_limiter
from app.services.timezone_utils import get_user_today


def test_day_cutoff_hour_rollover_math_and_today_lock(
    client: TestClient,
    regular_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 01:30 UTC on 2026-06-15 with cutoff 3 -> still counts as 2026-06-14
    simulated_now = datetime(2026, 6, 15, 1, 30, tzinfo=timezone.utc)
    assert get_user_today("UTC", day_cutoff_hour=3, now_utc=simulated_now) == date(2026, 6, 14)
    # At 03:00 UTC on 2026-06-15 with cutoff 3 -> rolls over to 2026-06-15
    at_cutoff = datetime(2026, 6, 15, 3, 0, tzinfo=timezone.utc)
    assert get_user_today("UTC", day_cutoff_hour=3, now_utc=at_cutoff) == date(2026, 6, 15)

    # Update user's day_cutoff_hour to 3 via PATCH /api/auth/me
    patch_resp = client.patch(
        "/api/auth/me",
        headers=regular_headers,
        json={"day_cutoff_hour": 3},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["day_cutoff_hour"] == 3

    habit = client.post(
        "/api/habits",
        headers=regular_headers,
        json={"name": "Late Night Study"},
    ).json()

    # Monkeypatch calendar_router.get_user_today to use simulated 01:30 UTC time
    monkeypatch.setattr(
        calendar_router,
        "get_user_today",
        lambda tz, cutoff=0: get_user_today(tz, day_cutoff_hour=cutoff, now_utc=simulated_now),
    )

    # 2026-06-14 is allowed (effective today), while 2026-06-15 is locked (403)
    ok_resp = client.put(
        "/api/logs",
        headers=regular_headers,
        json={"habit_id": habit["id"], "log_date": "2026-06-14", "completed": True},
    )
    assert ok_resp.status_code == 200

    locked_resp = client.put(
        "/api/logs",
        headers=regular_headers,
        json={"habit_id": habit["id"], "log_date": "2026-06-15", "completed": True},
    )
    assert locked_resp.status_code == 403


def test_register_with_seed_habits_starts_fresh_with_zero_logs(
    client: TestClient,
    db_session: Session,
) -> None:
    resp = client.post(
        "/api/auth/register",
        json={
            "name": "Converted User",
            "email": "converted@example.com",
            "password": "FreshPassword123!",
            "seed_habits": [
                {
                    "name": "Drink Water",
                    "category": "Health",
                    "routine_group": "morning",
                    "schedule_days": [0, 1, 2, 3, 4, 5, 6],
                    "target_value": 8,
                    "target_unit": "glasses",
                    "sort_order": 0,
                },
                {
                    "name": "Deep Work",
                    "category": "Focus",
                    "routine_group": "afternoon",
                    "schedule_days": [0, 1, 2, 3, 4],
                    "target_value": 1,
                    "sort_order": 1,
                },
            ],
        },
    )
    assert resp.status_code == 201
    token = resp.json()["access_token"]
    new_user_id = resp.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {token}"}

    habits_resp = client.get("/api/habits", headers=headers)
    assert habits_resp.status_code == 200
    habits = habits_resp.json()
    assert len(habits) == 2
    assert habits[0]["name"] == "Drink Water"
    assert habits[0]["target_value"] == 8

    # Strict realism: 0 logs and 0 check-ins created
    assert db_session.query(HabitLog).filter(HabitLog.user_id == new_user_id).count() == 0
    assert db_session.query(DailyCheckin).filter(DailyCheckin.user_id == new_user_id).count() == 0


def test_profile_update_change_password_and_delete_account(
    client: TestClient,
    db_session: Session,
    regular_user: User,
    regular_headers: dict[str, str],
) -> None:
    # Profile update + validation
    bad_cutoff = client.patch(
        "/api/auth/me",
        headers=regular_headers,
        json={"day_cutoff_hour": 5},
    )
    assert bad_cutoff.status_code == 422

    upd_resp = client.patch(
        "/api/auth/me",
        headers=regular_headers,
        json={"name": "Updated Name", "timezone": "Asia/Jakarta", "day_cutoff_hour": 2},
    )
    assert upd_resp.status_code == 200
    assert upd_resp.json()["name"] == "Updated Name"
    assert upd_resp.json()["day_cutoff_hour"] == 2

    # Change password: wrong current password fails
    bad_pwd = client.post(
        "/api/auth/change-password",
        headers=regular_headers,
        json={"current_password": "WrongPassword!", "new_password": "NewPassword456!"},
    )
    assert bad_pwd.status_code == 400

    ok_pwd = client.post(
        "/api/auth/change-password",
        headers=regular_headers,
        json={"current_password": "RegularPass123!", "new_password": "NewPassword456!"},
    )
    assert ok_pwd.status_code == 200

    # Can log in with new password
    login_resp = client.post(
        "/api/auth/login",
        json={"email": regular_user.email, "password": "NewPassword456!"},
    )
    assert login_resp.status_code == 200

    # Create a habit to confirm cascade delete
    client.post("/api/habits", headers=regular_headers, json={"name": "Cascade Test"})
    assert db_session.query(Habit).filter(Habit.user_id == regular_user.id).count() == 1

    # Delete account: wrong password fails
    bad_del = client.request(
        "DELETE",
        "/api/auth/me",
        headers=regular_headers,
        json={"password": "WrongPassword!"},
    )
    assert bad_del.status_code == 400

    ok_del = client.request(
        "DELETE",
        "/api/auth/me",
        headers=regular_headers,
        json={"password": "NewPassword456!"},
    )
    assert ok_del.status_code == 200
    assert db_session.query(User).filter(User.id == regular_user.id).first() is None
    assert db_session.query(Habit).filter(Habit.user_id == regular_user.id).count() == 0


def test_json_backup_export_and_import_round_trip_without_duplicates(
    client: TestClient,
    regular_headers: dict[str, str],
) -> None:
    today_iso = get_user_today("UTC").isoformat()
    habit = client.post(
        "/api/habits",
        headers=regular_headers,
        json={
            "name": "Evening Journal",
            "category": "Mind",
            "routine_group": "evening",
            "target_value": 1,
        },
    ).json()
    client.put(
        "/api/logs",
        headers=regular_headers,
        json={
            "habit_id": habit["id"],
            "log_date": today_iso,
            "completed": True,
            "note": "Great day",
        },
    )
    client.put(
        f"/api/checkins/{today_iso}",
        headers=regular_headers,
        json={"mood": 5, "energy": 4},
    )

    export_resp = client.get("/api/export/json", headers=regular_headers)
    assert export_resp.status_code == 200
    backup_data = export_resp.json()
    assert backup_data["version"] == 1
    assert len(backup_data["habits"]) == 1
    assert len(backup_data["logs"]) == 1
    assert len(backup_data["daily_checkins"]) == 1

    # Register a fresh account and import the backup
    reg_resp = client.post(
        "/api/auth/register",
        json={
            "name": "Restore Target",
            "email": "restore@example.com",
            "password": "RestorePass123!",
        },
    )
    target_headers = {"Authorization": f"Bearer {reg_resp.json()['access_token']}"}

    imp1 = client.post("/api/import/json", headers=target_headers, json=backup_data)
    assert imp1.status_code == 200
    assert imp1.json()["habits_created"] == 1
    assert imp1.json()["logs_upserted"] == 1
    assert imp1.json()["checkins_upserted"] == 1

    # Re-importing the exact same backup must match existing habit and create 0 duplicates
    imp2 = client.post("/api/import/json", headers=target_headers, json=backup_data)
    assert imp2.status_code == 200
    assert imp2.json()["habits_created"] == 0
    assert imp2.json()["habits_matched"] == 1

    # Invalid payload fails cleanly with 422
    bad_imp = client.post("/api/import/json", headers=target_headers, json={"version": "bad"})
    assert bad_imp.status_code == 422


def test_demo_account_blocked_on_batch3a_endpoints(
    client: TestClient,
    demo_headers: dict[str, str],
) -> None:
    assert (
        client.patch("/api/auth/me", headers=demo_headers, json={"day_cutoff_hour": 2}).status_code
        == 403
    )
    assert (
        client.post(
            "/api/auth/change-password",
            headers=demo_headers,
            json={"current_password": "abc", "new_password": "NewPassword123!"},
        ).status_code
        == 403
    )
    assert (
        client.request("DELETE", "/api/auth/me", headers=demo_headers, json={"password": "abc"}).status_code
        == 403
    )
    assert client.get("/api/export/json", headers=demo_headers).status_code == 403
    assert (
        client.post("/api/import/json", headers=demo_headers, json={"version": 1}).status_code
        == 403
    )


def test_auth_rate_limiting_triggers_429_and_health_returns_200(
    client: TestClient,
    regular_user: User,
) -> None:
    health_resp = client.get("/api/health")
    assert health_resp.status_code == 200
    assert health_resp.json() == {"status": "ok", "database": "connected"}

    auth_rate_limiter.reset()
    auth_rate_limiter.enabled = True
    try:
        # Login limit is 15 requests per 60s window; 16th must return 429 + Retry-After
        for _ in range(15):
            r = client.post(
                "/api/auth/login",
                json={"email": regular_user.email, "password": "WrongPassword!"},
            )
            assert r.status_code == 401

        limited_resp = client.post(
            "/api/auth/login",
            json={"email": regular_user.email, "password": "WrongPassword!"},
        )
        assert limited_resp.status_code == 429
        assert "Retry-After" in limited_resp.headers
    finally:
        auth_rate_limiter.enabled = False
        auth_rate_limiter.reset()
