from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.services.timezone_utils import get_user_today


def test_today_only_lock_and_admin_bypass(
    client: TestClient,
    regular_headers: dict[str, str],
    admin_headers: dict[str, str],
) -> None:
    today = get_user_today("UTC")
    yesterday_iso = (today - timedelta(days=1)).isoformat()
    tomorrow_iso = (today + timedelta(days=1)).isoformat()

    reg_habit = client.post(
        "/api/habits",
        headers=regular_headers,
        json={"name": "Read 15 Mins"},
    ).json()

    # Regular user blocked on past and future completion toggles (403)
    assert (
        client.put(
            "/api/logs",
            headers=regular_headers,
            json={"habit_id": reg_habit["id"], "log_date": yesterday_iso, "completed": True},
        ).status_code
        == 403
    )
    assert (
        client.put(
            "/api/logs",
            headers=regular_headers,
            json={"habit_id": reg_habit["id"], "log_date": tomorrow_iso, "completed": True},
        ).status_code
        == 403
    )

    # Regular user CAN save notes/links on past dates (200)
    note_resp = client.put(
        "/api/logs",
        headers=regular_headers,
        json={
            "habit_id": reg_habit["id"],
            "log_date": yesterday_iso,
            "note": "Read chapter 3",
            "doc_link": "https://example.com/notes",
        },
    )
    assert note_resp.status_code == 200
    assert note_resp.json()["log"]["note"] == "Read chapter 3"

    # Admin user bypasses date locks on past and future dates (200)
    admin_habit = client.post(
        "/api/habits",
        headers=admin_headers,
        json={"name": "Admin Audit Habit"},
    ).json()
    assert (
        client.put(
            "/api/logs",
            headers=admin_headers,
            json={"habit_id": admin_habit["id"], "log_date": yesterday_iso, "completed": True},
        ).status_code
        == 200
    )
    assert (
        client.put(
            "/api/logs",
            headers=admin_headers,
            json={"habit_id": admin_habit["id"], "log_date": tomorrow_iso, "completed": True},
        ).status_code
        == 200
    )


def test_excused_skip_monthly_quota_blocks_third_date(
    client: TestClient,
    admin_headers: dict[str, str],
) -> None:
    habit = client.post(
        "/api/habits",
        headers=admin_headers,
        json={"name": "Morning Run"},
    ).json()

    d1 = date(2026, 6, 1).isoformat()
    d2 = date(2026, 6, 2).isoformat()
    d3 = date(2026, 6, 3).isoformat()

    r1 = client.put(
        "/api/logs",
        headers=admin_headers,
        json={"habit_id": habit["id"], "log_date": d1, "is_skipped": True},
    )
    assert r1.status_code == 200
    assert r1.json()["skips_used_month"] == 1

    r2 = client.put(
        "/api/logs",
        headers=admin_headers,
        json={"habit_id": habit["id"], "log_date": d2, "is_skipped": True},
    )
    assert r2.status_code == 200
    assert r2.json()["skips_used_month"] == 2

    r3 = client.put(
        "/api/logs",
        headers=admin_headers,
        json={"habit_id": habit["id"], "log_date": d3, "is_skipped": True},
    )
    assert r3.status_code == 400


def test_habit_reorder_checkins_and_theme_validation(
    client: TestClient,
    regular_headers: dict[str, str],
) -> None:
    h1 = client.post(
        "/api/habits",
        headers=regular_headers,
        json={"name": "First Habit", "routine_group": "morning"},
    ).json()
    h2 = client.post(
        "/api/habits",
        headers=regular_headers,
        json={"name": "Second Habit", "routine_group": "morning"},
    ).json()

    reorder_resp = client.patch(
        "/api/habits/reorder",
        headers=regular_headers,
        json=[{"id": h2["id"], "sort_order": 0}, {"id": h1["id"], "sort_order": 1}],
    )
    assert reorder_resp.status_code == 200
    ordered_ids = [item["id"] for item in reorder_resp.json()]
    assert ordered_ids == [h2["id"], h1["id"]]

    # Daily mood & energy check-in
    today_iso = get_user_today("UTC").isoformat()
    checkin_resp = client.put(
        f"/api/checkins/{today_iso}",
        headers=regular_headers,
        json={"mood": 4, "energy": 3},
    )
    assert checkin_resp.status_code == 200
    assert checkin_resp.json()["mood"] == 4
    assert checkin_resp.json()["energy"] == 3

    # 6-theme validation
    for valid_theme in (
        "ios_dark",
        "clean_paper",
        "midnight_ocean",
        "matcha_forest",
        "espresso_warm",
        "nordic_sand",
    ):
        pref_resp = client.patch(
            "/api/auth/preferences",
            headers=regular_headers,
            json={"theme": valid_theme},
        )
        assert pref_resp.status_code == 200
        assert pref_resp.json()["theme"] == valid_theme

    invalid_pref = client.patch(
        "/api/auth/preferences",
        headers=regular_headers,
        json={"theme": "neon_purple_invalid"},
    )
    assert invalid_pref.status_code == 422


def test_export_csv_utf8_bom_and_formula_sanitization(
    client: TestClient,
    regular_headers: dict[str, str],
) -> None:
    today_iso = get_user_today("UTC").isoformat()
    habit = client.post(
        "/api/habits",
        headers=regular_headers,
        json={"name": "=SUM(A1:A2)", "category": "@Malicious"},
    ).json()

    client.put(
        "/api/logs",
        headers=regular_headers,
        json={
            "habit_id": habit["id"],
            "log_date": today_iso,
            "completed": True,
            "note": "+cmd|' /C calc'!A0",
        },
    )

    export_resp = client.get("/api/export/csv", headers=regular_headers)
    assert export_resp.status_code == 200
    raw_bytes = export_resp.content
    assert raw_bytes.startswith(b"\xef\xbb\xbf")  # UTF-8 BOM

    csv_text = raw_bytes.decode("utf-8-sig")
    assert "'=SUM(A1:A2)" in csv_text
    assert "'@Malicious" in csv_text
    assert "'+cmd|' /C calc'!A0" in csv_text
