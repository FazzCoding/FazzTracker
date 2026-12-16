import csv
from datetime import date, datetime, timezone
import io
import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.database import assert_not_demo_write, get_current_user, get_db
from app.models import DailyCheckin, Habit, HabitLog, User
from app.schemas import (
    JsonBackupPayload,
    JsonImportResponse,
    parse_schedule_days_string,
    serialize_schedule_days_list,
)

router = APIRouter(prefix="/api", tags=["export"])

FORMULA_TRIGGER_PREFIXES = ("=", "+", "-", "@")
UTF8_BOM = "\ufeff"


def _parse_optional_iso_date(raw_date: Optional[str], param_name: str) -> Optional[date]:
    if raw_date is None:
        return None
    cleaned = raw_date.strip()
    if not cleaned:
        return None
    try:
        return date.fromisoformat(cleaned)
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {param_name} '{raw_date}'. Expected YYYY-MM-DD.",
        ) from error


def sanitize_csv_field(raw_value: Optional[str]) -> str:
    if raw_value is None:
        return ""
    # Neutralize spreadsheet formula execution when opening user text in Excel/Sheets.
    if raw_value.startswith(FORMULA_TRIGGER_PREFIXES):
        return f"'{raw_value}"
    return raw_value


def _build_export_filename(parsed_start: Optional[date], parsed_end: Optional[date]) -> str:
    if parsed_start is not None and parsed_end is not None:
        range_slug = f"{parsed_start.isoformat()}-to-{parsed_end.isoformat()}"
    elif parsed_start is not None:
        range_slug = f"from-{parsed_start.isoformat()}"
    elif parsed_end is not None:
        range_slug = f"until-{parsed_end.isoformat()}"
    else:
        range_slug = "all-time"
    return f"fazztracker-{range_slug}.csv"


@router.get("/export/csv")
def export_habit_logs_csv(
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> StreamingResponse:
    parsed_start = _parse_optional_iso_date(start_date, "start_date")
    parsed_end = _parse_optional_iso_date(end_date, "end_date")

    if parsed_start is not None and parsed_end is not None and parsed_start > parsed_end:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="start_date must be less than or equal to end_date.",
        )

    query = (
        db.query(HabitLog, Habit)
        .join(Habit, HabitLog.habit_id == Habit.id)
        .filter(
            HabitLog.user_id == current_user.id,
            Habit.user_id == current_user.id,
        )
    )
    if parsed_start is not None:
        query = query.filter(HabitLog.log_date >= parsed_start)
    if parsed_end is not None:
        query = query.filter(HabitLog.log_date <= parsed_end)

    rows = query.order_by(HabitLog.log_date.desc(), Habit.name.asc()).all()

    csv_buffer = io.StringIO()
    csv_buffer.write(UTF8_BOM)
    writer = csv.writer(csv_buffer, lineterminator="\r\n")
    writer.writerow(
        [
            "date",
            "habit_name",
            "category",
            "routine_group",
            "completed",
            "is_skipped",
            "progress_value",
            "target_value",
            "target_unit",
            "note",
            "doc_link",
        ]
    )

    for log_entry, habit_entry in rows:
        target_val = max(1, habit_entry.target_value or 1)
        is_skipped = bool(log_entry.is_skipped)
        is_completed = False if is_skipped else bool(log_entry.completed)
        if is_skipped:
            resolved_progress = 0
        elif (log_entry.progress_value or 0) > 0:
            resolved_progress = int(log_entry.progress_value)
        else:
            resolved_progress = target_val if is_completed else 0

        writer.writerow(
            [
                log_entry.log_date.isoformat(),
                sanitize_csv_field(habit_entry.name),
                sanitize_csv_field(habit_entry.category),
                sanitize_csv_field(habit_entry.routine_group or "anytime"),
                "true" if is_completed else "false",
                "true" if is_skipped else "false",
                str(resolved_progress),
                str(target_val),
                sanitize_csv_field(habit_entry.target_unit),
                sanitize_csv_field(log_entry.note),
                sanitize_csv_field(log_entry.doc_link),
            ]
        )

    filename = _build_export_filename(parsed_start, parsed_end)
    csv_bytes = csv_buffer.getvalue().encode("utf-8")

    return StreamingResponse(
        iter([csv_bytes]),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.get("/export/json")
def export_user_backup_json(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> StreamingResponse:
    assert_not_demo_write(current_user)
    user_habits = (
        db.query(Habit)
        .filter(Habit.user_id == current_user.id)
        .order_by(Habit.sort_order.asc(), Habit.id.asc())
        .all()
    )
    habit_by_id = {habit.id: habit for habit in user_habits}
    user_logs = (
        db.query(HabitLog)
        .filter(HabitLog.user_id == current_user.id)
        .order_by(HabitLog.log_date.asc(), HabitLog.habit_id.asc())
        .all()
    )
    user_checkins = (
        db.query(DailyCheckin)
        .filter(DailyCheckin.user_id == current_user.id)
        .order_by(DailyCheckin.checkin_date.asc())
        .all()
    )

    backup_doc = {
        "version": 1,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user_settings": {
            "theme": current_user.theme,
            "timezone": current_user.timezone,
            "day_cutoff_hour": int(current_user.day_cutoff_hour or 0),
        },
        "habits": [
            {
                "id": h.id,
                "name": h.name,
                "category": h.category,
                "routine_group": h.routine_group or "anytime",
                "sort_order": int(h.sort_order or 0),
                "target_value": max(1, int(h.target_value or 1)),
                "target_unit": h.target_unit,
                "schedule_days": parse_schedule_days_string(h.schedule_days),
                "is_active": bool(h.is_active),
                "is_archived": bool(h.is_archived),
                "archived_at": h.archived_at.isoformat() if h.archived_at else None,
            }
            for h in user_habits
        ],
        "logs": [
            {
                "habit_id": log_item.habit_id,
                "habit_name": habit_by_id[log_item.habit_id].name
                if log_item.habit_id in habit_by_id
                else None,
                "habit_routine_group": (
                    habit_by_id[log_item.habit_id].routine_group or "anytime"
                )
                if log_item.habit_id in habit_by_id
                else None,
                "log_date": log_item.log_date.isoformat(),
                "completed": bool(log_item.completed),
                "progress_value": int(log_item.progress_value or 0),
                "is_skipped": bool(log_item.is_skipped),
                "doc_link": log_item.doc_link,
                "note": log_item.note,
            }
            for log_item in user_logs
        ],
        "daily_checkins": [
            {
                "checkin_date": checkin_item.checkin_date.isoformat(),
                "mood": checkin_item.mood,
                "energy": checkin_item.energy,
            }
            for checkin_item in user_checkins
        ],
    }

    today_slug = datetime.now(timezone.utc).date().isoformat()
    filename = f"fazztracker-backup-{today_slug}.json"
    json_bytes = json.dumps(backup_doc, indent=2, ensure_ascii=False).encode("utf-8")

    return StreamingResponse(
        iter([json_bytes]),
        media_type="application/json; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.post("/import/json", response_model=JsonImportResponse)
def import_user_backup_json(
    payload: JsonBackupPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JsonImportResponse:
    assert_not_demo_write(current_user)

    existing_habits = (
        db.query(Habit)
        .filter(Habit.user_id == current_user.id)
        .all()
    )
    existing_by_key: dict[tuple[str, str], Habit] = {
        (h.name.strip().lower(), (h.routine_group or "anytime").strip().lower()): h
        for h in existing_habits
    }

    exported_id_to_habit: dict[int, Habit] = {}
    habits_created = 0
    habits_matched = 0

    for item in payload.habits:
        key = (item.name.strip().lower(), item.routine_group.lower())
        matched = existing_by_key.get(key)
        if matched is not None:
            habits_matched += 1
            if item.id is not None:
                exported_id_to_habit[item.id] = matched
            continue

        new_habit = Habit(
            user_id=current_user.id,
            name=item.name,
            category=item.category,
            routine_group=item.routine_group,
            sort_order=item.sort_order,
            target_value=item.target_value,
            target_unit=item.target_unit,
            schedule_days=serialize_schedule_days_list(item.schedule_days),
            is_active=not item.is_archived if item.is_archived else item.is_active,
            is_archived=item.is_archived,
            archived_at=item.archived_at,
        )
        db.add(new_habit)
        db.flush()
        existing_by_key[key] = new_habit
        if item.id is not None:
            exported_id_to_habit[item.id] = new_habit
        habits_created += 1

    logs_upserted = 0
    for log_item in payload.logs:
        target_habit: Habit | None = None
        if log_item.habit_id is not None and log_item.habit_id in exported_id_to_habit:
            target_habit = exported_id_to_habit[log_item.habit_id]
        elif log_item.habit_name:
            routine_key = (log_item.habit_routine_group or "anytime").lower()
            target_habit = existing_by_key.get((log_item.habit_name.strip().lower(), routine_key))

        if target_habit is None:
            continue

        existing_log = (
            db.query(HabitLog)
            .filter(
                HabitLog.user_id == current_user.id,
                HabitLog.habit_id == target_habit.id,
                HabitLog.log_date == log_item.log_date,
            )
            .first()
        )
        is_skipped = bool(log_item.is_skipped)
        is_completed = False if is_skipped else bool(log_item.completed)
        progress_val = 0 if is_skipped else int(log_item.progress_value or 0)

        if existing_log is None:
            db.add(
                HabitLog(
                    user_id=current_user.id,
                    habit_id=target_habit.id,
                    log_date=log_item.log_date,
                    completed=is_completed,
                    progress_value=progress_val,
                    is_skipped=is_skipped,
                    doc_link=log_item.doc_link,
                    note=log_item.note,
                )
            )
        else:
            existing_log.completed = is_completed
            existing_log.progress_value = progress_val
            existing_log.is_skipped = is_skipped
            existing_log.doc_link = log_item.doc_link
            existing_log.note = log_item.note
        logs_upserted += 1

    checkins_upserted = 0
    for checkin_item in payload.daily_checkins:
        existing_checkin = (
            db.query(DailyCheckin)
            .filter(
                DailyCheckin.user_id == current_user.id,
                DailyCheckin.checkin_date == checkin_item.checkin_date,
            )
            .first()
        )
        if existing_checkin is None:
            db.add(
                DailyCheckin(
                    user_id=current_user.id,
                    checkin_date=checkin_item.checkin_date,
                    mood=checkin_item.mood,
                    energy=checkin_item.energy,
                )
            )
        else:
            existing_checkin.mood = checkin_item.mood
            existing_checkin.energy = checkin_item.energy
        checkins_upserted += 1

    db.commit()
    return JsonImportResponse(
        habits_created=habits_created,
        habits_matched=habits_matched,
        logs_upserted=logs_upserted,
        checkins_upserted=checkins_upserted,
        detail=(
            f"Imported {habits_created} new habits ({habits_matched} matched), "
            f"{logs_upserted} logs, and {checkins_upserted} check-ins."
        ),
    )
