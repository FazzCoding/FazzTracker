import logging

from sqlalchemy.orm import Session

from app.config import settings
from app.models import User
from app.services.security import hash_password, verify_password

logger = logging.getLogger("fazztracker")


def ensure_admin_user(
    db: Session,
    admin_email: str | None = None,
    admin_password: str | None = None,
) -> User | None:
    resolved_email = (
        settings.admin_email if admin_email is None else admin_email
    ).strip().lower()
    resolved_password = (
        settings.admin_password if admin_password is None else admin_password
    ).strip()

    if not resolved_email or not resolved_password:
        return None

    if resolved_email == settings.guest_user_email:
        logger.warning("ADMIN_EMAIL cannot match the reserved guest demo account; skipping admin seed.")
        return None

    if len(resolved_password.encode("utf-8")) > 72:
        logger.warning("ADMIN_PASSWORD exceeds 72 UTF-8 bytes required by bcrypt; skipping admin seed.")
        return None

    existing_user = db.query(User).filter(User.email == resolved_email).first()
    if existing_user is not None:
        has_changes = False
        if not existing_user.is_admin:
            existing_user.is_admin = True
            has_changes = True
        if not existing_user.password_hash or not verify_password(
            resolved_password,
            existing_user.password_hash,
        ):
            existing_user.password_hash = hash_password(resolved_password)
            has_changes = True
        if has_changes:
            db.commit()
            db.refresh(existing_user)
        return existing_user

    created_admin = User(
        email=resolved_email,
        name="Admin",
        auth_provider="local",
        password_hash=hash_password(resolved_password),
        theme="ios_dark",
        is_admin=True,
    )
    db.add(created_admin)
    db.commit()
    db.refresh(created_admin)
    return created_admin
