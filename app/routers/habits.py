from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import assert_not_demo_write, get_current_user, get_db
from app.models import Habit, User
from app.schemas import (
    HabitCreate,
    HabitRead,
    HabitReorderItem,
    HabitReorderRequest,
    HabitUpdate,
    PresetKey,
    PresetRequest,
    PresetResponse,
    ROUTINE_GROUP_ORDER,
    serialize_schedule_days_list,
)
from app.services.timezone_utils import get_user_today

router = APIRouter(prefix="/api/habits", tags=["habits"])

STARTER_PRESETS: dict[PresetKey, tuple[str, list[str]]] = {
    "daily_essentials": (
        "Daily",
        [
            "Membersihkan kamar",
            "Sarapan",
            "Olahraga",
            "Membuang sampah",
            "Belajar",
            "Berbagi kebaikan",
            "Ibadah",
            "Melakukan hobi",
        ],
    ),
    "student_focus": (
        "Focus",
        [
            "Deep Work 2 Jam",
            "Review Materi Kuliah",
            "Latihan Coding",
            "Baca 10 Halaman",
            "Tidur Sebelum 23.00",
        ],
    ),
    "wellness": (
        "Wellness",
        [
            "Minum 2L Air",
            "Olahraga 30 Menit",
            "Sarapan Sehat",
            "Jalan 5.000 Langkah",
            "Tanpa Layar Sebelum Tidur",
        ],
    ),
}


def _get_owned_habit_or_404(db: Session, habit_id: int, user_id: int) -> Habit:
    habit = (
        db.query(Habit)
        .filter(Habit.id == habit_id, Habit.user_id == user_id)
        .first()
    )
    if habit is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Habit not found.")
    return habit


def _sort_habits_for_display(habits: list[Habit]) -> list[Habit]:
    return sorted(
        habits,
        key=lambda item: (
            ROUTINE_GROUP_ORDER.get((item.routine_group or "anytime").lower(), 3),
            item.sort_order or 0,
            item.id,
        ),
    )


def _next_sort_order_for_user(db: Session, user_id: int) -> int:
    current_max = (
        db.query(func.max(Habit.sort_order))
        .filter(Habit.user_id == user_id)
        .scalar()
    )
    return int(current_max) + 1 if current_max is not None else 0


@router.get("", response_model=list[HabitRead])
def list_habits(
    include_archived: bool = Query(default=False),
    include_inactive: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[Habit]:
    should_include_archived = include_archived or include_inactive
    query = db.query(Habit).filter(Habit.user_id == current_user.id)
    if not should_include_archived:
        query = query.filter(Habit.is_archived.is_(False), Habit.is_active.is_(True))
    return _sort_habits_for_display(query.all())


@router.post("", response_model=HabitRead, status_code=status.HTTP_201_CREATED)
def create_habit(
    payload: HabitCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Habit:
    assert_not_demo_write(current_user)
    resolved_sort_order = (
        payload.sort_order
        if payload.sort_order is not None
        else _next_sort_order_for_user(db, current_user.id)
    )
    resolved_unit = payload.target_unit if payload.target_value > 1 else payload.target_unit
    new_habit = Habit(
        user_id=current_user.id,
        name=payload.name,
        category=payload.category,
        routine_group=payload.routine_group,
        sort_order=resolved_sort_order,
        target_value=payload.target_value,
        target_unit=resolved_unit,
        schedule_days=serialize_schedule_days_list(payload.schedule_days),
        is_active=True,
        is_archived=False,
        archived_at=None,
    )
    db.add(new_habit)
    db.commit()
    db.refresh(new_habit)
    return new_habit


@router.post("/presets", response_model=PresetResponse)
def apply_starter_preset(
    payload: PresetRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PresetResponse:
    assert_not_demo_write(current_user)
    category_label, preset_names = STARTER_PRESETS[payload.preset]
    existing_habits = (
        db.query(Habit)
        .filter(Habit.user_id == current_user.id)
        .order_by(Habit.id.asc())
        .all()
    )
    existing_by_normalized_name: dict[str, Habit] = {}
    for habit in existing_habits:
        normalized_key = habit.name.strip().lower()
        if normalized_key not in existing_by_normalized_name or not habit.is_archived:
            existing_by_normalized_name[normalized_key] = habit

    next_order = _next_sort_order_for_user(db, current_user.id)
    added_habits: list[Habit] = []
    for habit_name in preset_names:
        normalized_name = habit_name.strip().lower()
        matched_habit = existing_by_normalized_name.get(normalized_name)

        if matched_habit is not None:
            if matched_habit.is_archived or not matched_habit.is_active:
                matched_habit.is_archived = False
                matched_habit.archived_at = None
                matched_habit.is_active = True
                if not matched_habit.category:
                    matched_habit.category = category_label
                added_habits.append(matched_habit)
            continue

        created_habit = Habit(
            user_id=current_user.id,
            name=habit_name,
            category=category_label,
            routine_group="anytime",
            sort_order=next_order,
            target_value=1,
            target_unit=None,
            schedule_days="0,1,2,3,4,5,6",
            is_active=True,
            is_archived=False,
            archived_at=None,
        )
        next_order += 1
        db.add(created_habit)
        existing_by_normalized_name[normalized_name] = created_habit
        added_habits.append(created_habit)

    db.commit()
    for habit in added_habits:
        db.refresh(habit)

    return PresetResponse(
        preset=payload.preset,
        added_count=len(added_habits),
        habits=[HabitRead.model_validate(habit) for habit in added_habits],
    )


@router.patch("/reorder", response_model=list[HabitRead])
def reorder_habits(
    payload: list[HabitReorderItem] | HabitReorderRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[Habit]:
    assert_not_demo_write(current_user)
    reorder_items = payload.items if isinstance(payload, HabitReorderRequest) else payload
    if not reorder_items:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reorder list cannot be empty.",
        )

    owned_habits = (
        db.query(Habit)
        .filter(Habit.user_id == current_user.id)
        .all()
    )
    habit_by_id = {habit.id: habit for habit in owned_habits}

    for entry in reorder_items:
        target_habit = habit_by_id.get(entry.id)
        if target_habit is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Habit {entry.id} not found.",
            )
        target_habit.sort_order = entry.sort_order

    db.commit()
    active_habits = [
        habit for habit in owned_habits if not habit.is_archived and habit.is_active
    ]
    return _sort_habits_for_display(active_habits)


@router.patch("/{habit_id}", response_model=HabitRead)
def update_habit(
    habit_id: int,
    payload: HabitUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Habit:
    assert_not_demo_write(current_user)
    habit = _get_owned_habit_or_404(db, habit_id, current_user.id)

    if "name" in payload.model_fields_set and payload.name is not None:
        habit.name = payload.name
    if "category" in payload.model_fields_set:
        habit.category = payload.category
    if "routine_group" in payload.model_fields_set and payload.routine_group is not None:
        habit.routine_group = payload.routine_group
    if "sort_order" in payload.model_fields_set and payload.sort_order is not None:
        habit.sort_order = payload.sort_order
    if "target_value" in payload.model_fields_set and payload.target_value is not None:
        habit.target_value = payload.target_value
        if habit.target_value == 1 and "target_unit" not in payload.model_fields_set:
            habit.target_unit = None
    if "target_unit" in payload.model_fields_set:
        habit.target_unit = payload.target_unit
    if "schedule_days" in payload.model_fields_set and payload.schedule_days is not None:
        habit.schedule_days = serialize_schedule_days_list(payload.schedule_days)

    if "is_archived" in payload.model_fields_set and payload.is_archived is not None:
        habit.is_archived = payload.is_archived
        habit.is_active = not payload.is_archived
        habit.archived_at = get_user_today(current_user.timezone, current_user.day_cutoff_hour) if payload.is_archived else None
    elif "is_active" in payload.model_fields_set and payload.is_active is not None:
        habit.is_active = payload.is_active
        habit.is_archived = not payload.is_active
        habit.archived_at = None if payload.is_active else get_user_today(current_user.timezone, current_user.day_cutoff_hour)

    db.commit()
    db.refresh(habit)
    return habit


@router.post("/{habit_id}/archive", response_model=HabitRead)
def archive_habit(
    habit_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Habit:
    assert_not_demo_write(current_user)
    habit = _get_owned_habit_or_404(db, habit_id, current_user.id)
    habit.is_archived = True
    habit.is_active = False
    habit.archived_at = get_user_today(current_user.timezone, current_user.day_cutoff_hour)
    db.commit()
    db.refresh(habit)
    return habit


@router.post("/{habit_id}/unarchive", response_model=HabitRead)
def unarchive_habit(
    habit_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Habit:
    assert_not_demo_write(current_user)
    habit = _get_owned_habit_or_404(db, habit_id, current_user.id)
    habit.is_archived = False
    habit.is_active = True
    habit.archived_at = None
    db.commit()
    db.refresh(habit)
    return habit


@router.delete("/{habit_id}", response_model=HabitRead)
def permanently_delete_habit(
    habit_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> HabitRead:
    assert_not_demo_write(current_user)
    habit = _get_owned_habit_or_404(db, habit_id, current_user.id)
    snapshot = HabitRead.model_validate(habit)
    db.delete(habit)
    db.commit()
    return snapshot
