import csv
from datetime import date
import io
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.database import get_current_user, get_db
from app.models import Habit, HabitLog, User

router = APIRouter(prefix="/api/export", tags=["export"])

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


@router.get("/csv")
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
