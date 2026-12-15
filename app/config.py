from dataclasses import dataclass
import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DEFAULT_DEV_JWT_SECRET = "fazztracker-local-dev-only-jwt-secret-key-32b"


def resolve_database_url() -> str:
    raw_url = os.getenv("DATABASE_URL", "").strip()
    if not raw_url or raw_url in {"sqlite:///./fazztracker.db", "sqlite:///fazztracker.db"}:
        sqlite_path = (BASE_DIR / "fazztracker.db").as_posix()
        return f"sqlite:///{sqlite_path}"
    # Map standard postgres:// and postgresql:// URLs to psycopg v3 dialect automatically.
    if raw_url.startswith("postgres://"):
        return raw_url.replace("postgres://", "postgresql+psycopg://", 1)
    if raw_url.startswith("postgresql://"):
        return raw_url.replace("postgresql://", "postgresql+psycopg://", 1)
    return raw_url


def _parse_cors_origins() -> tuple[str, ...]:
    raw_origins = os.getenv(
        "CORS_ORIGINS",
        "http://127.0.0.1:8000,http://localhost:8000",
    )
    parsed = tuple(origin.strip() for origin in raw_origins.split(",") if origin.strip())
    return parsed or ("http://127.0.0.1:8000",)


def _parse_positive_int(env_name: str, fallback: int) -> int:
    raw_value = os.getenv(env_name, "").strip()
    if not raw_value:
        return fallback
    try:
        parsed_value = int(raw_value)
        return parsed_value if parsed_value > 0 else fallback
    except ValueError:
        return fallback


@dataclass(frozen=True)
class Settings:
    app_name: str
    app_version: str
    database_url: str
    static_dir: Path
    jwt_secret_key: str
    is_using_default_jwt_secret: bool
    jwt_algorithm: str
    access_token_expire_minutes: int
    cors_origins: tuple[str, ...]
    guest_user_email: str
    guest_user_name: str
    admin_email: str
    admin_password: str


def build_settings() -> Settings:
    raw_jwt_secret = os.getenv("JWT_SECRET_KEY", "").strip()
    jwt_secret = raw_jwt_secret if raw_jwt_secret else DEFAULT_DEV_JWT_SECRET
    is_default_secret = (not raw_jwt_secret) or (
        jwt_secret in {DEFAULT_DEV_JWT_SECRET, "replace-with-a-secure-random-32-byte-secret-key"}
    )
    admin_email = os.getenv("ADMIN_EMAIL", "").strip().lower()
    admin_password = os.getenv("ADMIN_PASSWORD", "").strip()

    return Settings(
        app_name="FazzTracker",
        app_version="0.3.0",
        database_url=resolve_database_url(),
        static_dir=BASE_DIR / "static",
        jwt_secret_key=jwt_secret,
        is_using_default_jwt_secret=is_default_secret,
        jwt_algorithm=os.getenv("JWT_ALGORITHM", "HS256").strip() or "HS256",
        access_token_expire_minutes=_parse_positive_int("ACCESS_TOKEN_EXPIRE_MINUTES", 1440),
        cors_origins=_parse_cors_origins(),
        guest_user_email="demo@fazztracker.app",
        guest_user_name="Demo Guest",
        admin_email=admin_email,
        admin_password=admin_password,
    )


settings = build_settings()
