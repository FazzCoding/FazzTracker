from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_current_user, get_db, is_demo_user
from app.models import Habit, HabitLog, User
from app.schemas import (
    AdminDeleteUserResponse,
    AdminResetGuestResponse,
    AdminUserRead,
)
from app.services.guest_seed import reset_guest_demo_user

router = APIRouter(prefix="/api/admin", tags=["admin"])


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if not current_user.is_admin or is_demo_user(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required.",
        )
    return current_user


@router.get("/users", response_model=list[AdminUserRead])
def list_users_for_admin(
    db: Session = Depends(get_db),
    _admin_user: User = Depends(require_admin),
) -> list[AdminUserRead]:
    users = db.query(User).order_by(User.created_at.asc(), User.id.asc()).all()

    habit_counts = dict(
        db.query(Habit.user_id, func.count(Habit.id))
        .group_by(Habit.user_id)
        .all()
    )
    log_counts = dict(
        db.query(HabitLog.user_id, func.count(HabitLog.id))
        .group_by(HabitLog.user_id)
        .all()
    )

    return [
        AdminUserRead(
            id=user_record.id,
            name=user_record.name,
            email=user_record.email,
            auth_provider=user_record.auth_provider,
            is_admin=bool(user_record.is_admin),
            created_at=user_record.created_at,
            habit_count=int(habit_counts.get(user_record.id, 0)),
            log_count=int(log_counts.get(user_record.id, 0)),
        )
        for user_record in users
    ]


@router.delete("/users/{user_id}", response_model=AdminDeleteUserResponse)
def delete_non_admin_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_admin: User = Depends(require_admin),
) -> AdminDeleteUserResponse:
    if user_id == current_admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete your own admin account.",
        )

    target_user = db.query(User).filter(User.id == user_id).first()
    if target_user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    if target_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete an admin account.",
        )

    db.delete(target_user)
    db.commit()
    return AdminDeleteUserResponse(
        deleted_user_id=user_id,
        detail="User deleted.",
    )


@router.post("/reset-guest", response_model=AdminResetGuestResponse)
def reset_guest_account(
    db: Session = Depends(get_db),
    _admin_user: User = Depends(require_admin),
) -> AdminResetGuestResponse:
    guest_user, habit_count, log_count = reset_guest_demo_user(db)
    return AdminResetGuestResponse(
        email=guest_user.email,
        habit_count=habit_count,
        log_count=log_count,
        detail="Demo guest account reset and re-seeded.",
    )
