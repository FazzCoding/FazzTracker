from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.config import settings
from app.database import assert_not_demo_write, get_current_user, get_db, is_demo_user
from app.models import DailyCheckin, Habit, HabitLog, User
from app.schemas import (
    AuthLoginRequest,
    AuthRegisterRequest,
    AuthTokenResponse,
    DailyCheckinRead,
    DemoSnapshotResponse,
    HabitLogRead,
    HabitRead,
    ROUTINE_GROUP_ORDER,
    UserPreferencesUpdate,
    UserProfileRead,
)
from app.services.guest_seed import ensure_guest_demo_user
from app.services.security import (
    create_access_token,
    hash_password,
    verify_password,
)
from app.services.timezone_utils import get_user_today

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _build_token_response(user: User) -> AuthTokenResponse:
    token = create_access_token(user_id=user.id, email=user.email)
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        user=UserProfileRead.model_validate(user),
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
def register_with_email(
    payload: AuthRegisterRequest,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    if payload.email == settings.guest_user_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This email address is reserved for Demo Mode.",
        )

    existing_user = db.query(User).filter(User.email == payload.email).first()
    if existing_user is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    new_user = User(
        email=payload.email,
        name=payload.name,
        auth_provider="local",
        password_hash=hash_password(payload.password),
        theme="ios_dark",
        is_admin=False,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    return _build_token_response(new_user)


@router.post("/login", response_model=AuthTokenResponse)
def login_with_email(
    payload: AuthLoginRequest,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    matched_user = db.query(User).filter(User.email == payload.email).first()
    if (
        matched_user is None
        or not matched_user.password_hash
        or not verify_password(payload.password, matched_user.password_hash)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return _build_token_response(matched_user)


@router.post("/guest", response_model=AuthTokenResponse)
def login_as_guest_demo(db: Session = Depends(get_db)) -> AuthTokenResponse:
    guest_user = ensure_guest_demo_user(db)
    return _build_token_response(guest_user)


@router.get("/me", response_model=UserProfileRead)
def get_authenticated_profile(
    current_user: User = Depends(get_current_user),
) -> UserProfileRead:
    return UserProfileRead.model_validate(current_user)


@router.get("/demo-snapshot", response_model=DemoSnapshotResponse)
def get_demo_sandbox_snapshot(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DemoSnapshotResponse:
    if not is_demo_user(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo snapshot is only available in Demo Mode.",
        )

    demo_user = ensure_guest_demo_user(db)
    raw_habits = (
        db.query(Habit)
        .filter(Habit.user_id == demo_user.id)
        .all()
    )
    seeded_habits = sorted(
        raw_habits,
        key=lambda item: (
            ROUTINE_GROUP_ORDER.get((item.routine_group or "anytime").lower(), 3),
            item.sort_order or 0,
            item.id,
        ),
    )
    seeded_logs = (
        db.query(HabitLog)
        .filter(HabitLog.user_id == demo_user.id)
        .order_by(HabitLog.log_date.asc(), HabitLog.habit_id.asc())
        .all()
    )
    seeded_checkins = (
        db.query(DailyCheckin)
        .filter(DailyCheckin.user_id == demo_user.id)
        .order_by(DailyCheckin.checkin_date.asc())
        .all()
    )
    today_iso = get_user_today(demo_user.timezone).isoformat()

    return DemoSnapshotResponse(
        user=UserProfileRead.model_validate(demo_user),
        today_date=today_iso,
        habits=[HabitRead.model_validate(habit) for habit in seeded_habits],
        logs=[HabitLogRead.model_validate(log_entry) for log_entry in seeded_logs],
        checkins=[DailyCheckinRead.model_validate(entry) for entry in seeded_checkins],
    )


@router.patch("/preferences", response_model=UserProfileRead)
def update_user_preferences(
    payload: UserPreferencesUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> UserProfileRead:
    assert_not_demo_write(current_user)
    if "name" in payload.model_fields_set and payload.name is not None:
        current_user.name = payload.name
    if "theme" in payload.model_fields_set and payload.theme is not None:
        current_user.theme = payload.theme
    if "timezone" in payload.model_fields_set and payload.timezone is not None:
        current_user.timezone = payload.timezone

    db.commit()
    db.refresh(current_user)
    return UserProfileRead.model_validate(current_user)
