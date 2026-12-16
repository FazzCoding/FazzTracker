from __future__ import annotations

import atexit
from collections.abc import Generator
from pathlib import Path
import os
import tempfile

# Pin DATABASE_URL to a disposable SQLite file BEFORE importing app modules
# so tests never open a connection to Neon PostgreSQL.
_BOOTSTRAP_DB_DIR = tempfile.TemporaryDirectory(prefix="fazztracker_test_boot_")
_BOOTSTRAP_DB_PATH = Path(_BOOTSTRAP_DB_DIR.name) / "bootstrap.db"
os.environ["DATABASE_URL"] = f"sqlite:///{_BOOTSTRAP_DB_PATH.as_posix()}"
os.environ.setdefault("JWT_SECRET_KEY", "test-only-jwt-secret-key-at-least-32-chars")
os.environ.pop("ADMIN_EMAIL", None)
os.environ.pop("ADMIN_PASSWORD", None)
atexit.register(_BOOTSTRAP_DB_DIR.cleanup)

from fastapi.testclient import TestClient  # noqa: E402
import pytest  # noqa: E402
from sqlalchemy import create_engine, event  # noqa: E402
from sqlalchemy.engine import Engine  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402

from app.config import settings  # noqa: E402
from app.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402
from app.services.rate_limit import auth_rate_limiter  # noqa: E402
from app.services.security import create_access_token, hash_password  # noqa: E402


@pytest.fixture(autouse=True)
def _reset_rate_limiter() -> Generator[None, None, None]:
    auth_rate_limiter.enabled = False
    auth_rate_limiter.reset()
    yield
    auth_rate_limiter.enabled = False
    auth_rate_limiter.reset()


@pytest.fixture()
def db_session(tmp_path: Path) -> Generator[Session, None, None]:
    test_db_file = tmp_path / "test_fazztracker.db"
    test_engine = create_engine(
        f"sqlite:///{test_db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(test_engine, "connect")
    def _set_sqlite_pragma(dbapi_connection: object, _connection_record: object) -> None:
        cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        test_engine.dispose()


@pytest.fixture()
def client(db_session: Session) -> Generator[TestClient, None, None]:
    def _override_get_db() -> Generator[Session, None, None]:
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def _make_auth_header(user: User) -> dict[str, str]:
    token = create_access_token(user_id=user.id, email=user.email)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def regular_user(db_session: Session) -> User:
    user = User(
        email="regular@example.com",
        name="Regular User",
        auth_provider="local",
        password_hash=hash_password("RegularPass123!"),
        theme="ios_dark",
        timezone="UTC",
        is_admin=False,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture()
def regular_headers(regular_user: User) -> dict[str, str]:
    return _make_auth_header(regular_user)


@pytest.fixture()
def admin_user(db_session: Session) -> User:
    user = User(
        email="admin@example.com",
        name="Admin User",
        auth_provider="local",
        password_hash=hash_password("AdminPass123!"),
        theme="ios_dark",
        timezone="UTC",
        is_admin=True,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture()
def admin_headers(admin_user: User) -> dict[str, str]:
    return _make_auth_header(admin_user)


@pytest.fixture()
def demo_user(db_session: Session) -> User:
    user = User(
        email=settings.guest_user_email,
        name="Demo Guest",
        auth_provider="guest",
        password_hash=None,
        theme="ios_dark",
        timezone="UTC",
        is_admin=False,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture()
def demo_headers(demo_user: User) -> dict[str, str]:
    return _make_auth_header(demo_user)
