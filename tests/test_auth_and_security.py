from fastapi.testclient import TestClient

from app.models import User
from app.services.timezone_utils import get_user_today


def test_register_and_login_jwt_blocks_is_admin_elevation(client: TestClient) -> None:
    register_resp = client.post(
        "/api/auth/register",
        json={
            "name": "Alice",
            "email": "alice@example.com",
            "password": "StrongPassword123!",
            "is_admin": True,  # Extra field must be ignored; never elevates privileges.
        },
    )
    assert register_resp.status_code == 201
    reg_body = register_resp.json()
    assert reg_body["access_token"]
    assert reg_body["user"]["is_admin"] is False
    assert reg_body["user"]["is_demo"] is False

    login_resp = client.post(
        "/api/auth/login",
        json={
            "email": "alice@example.com",
            "password": "StrongPassword123!",
        },
    )
    assert login_resp.status_code == 200
    token = login_resp.json()["access_token"]

    me_resp = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "alice@example.com"
    assert me_resp.json()["is_admin"] is False


def test_login_wrong_password_returns_401(client: TestClient, regular_user: User) -> None:
    resp = client.post(
        "/api/auth/login",
        json={"email": regular_user.email, "password": "WrongPassword!"},
    )
    assert resp.status_code == 401


def test_admin_rbac_enforcement(
    client: TestClient,
    regular_headers: dict[str, str],
    demo_headers: dict[str, str],
    admin_headers: dict[str, str],
) -> None:
    assert client.get("/api/admin/users").status_code == 401
    assert client.get("/api/admin/users", headers=regular_headers).status_code == 403
    assert client.get("/api/admin/users", headers=demo_headers).status_code == 403

    admin_resp = client.get("/api/admin/users", headers=admin_headers)
    assert admin_resp.status_code == 200
    assert isinstance(admin_resp.json(), list)
    assert len(admin_resp.json()) >= 1


def test_demo_sandbox_write_guards_return_403(
    client: TestClient,
    demo_headers: dict[str, str],
) -> None:
    today_iso = get_user_today("UTC").isoformat()

    assert (
        client.post(
            "/api/habits",
            headers=demo_headers,
            json={"name": "Should Not Persist"},
        ).status_code
        == 403
    )
    assert (
        client.patch(
            "/api/auth/preferences",
            headers=demo_headers,
            json={"theme": "clean_paper"},
        ).status_code
        == 403
    )
    assert (
        client.put(
            "/api/logs",
            headers=demo_headers,
            json={"habit_id": 1, "log_date": today_iso, "completed": True},
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"/api/checkins/{today_iso}",
            headers=demo_headers,
            json={"mood": 5, "energy": 4},
        ).status_code
        == 403
    )
    # Read-only insights endpoint remains accessible for demo user.
    assert client.get("/api/insights", headers=demo_headers).status_code == 200
