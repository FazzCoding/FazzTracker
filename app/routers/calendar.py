import calendar
from collections import defaultdict
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_current_user, get_db
from app.models import Habit, HabitLog, User
from app.schemas import (
    DailyHabitChecklistItem,
    DayCalendarResponse,
    DayProgressSummary,
    HabitLogRead,
    LogUpsertRequest,
    LogUpsertResponse,
    MonthCalendarResponse,
    MonthProgressSummary,
    WeekCalendarResponse,
    WeeklyHabitProgress,
    YearCalendarResponse,
    parse_schedule_days_string,
)
from app.services.analytics import (
    HabitScheduleRule,
    calculate_monthly_summary,
    calculate_percentage,
    calculate_scheduled_daily_tally,
    calculate_streaks,
    calculate_weekly_matrix,
    calculate_yearly_summary,
    get_week_bounds,
    is_habit_active_on_date,
    is_habit_due_on_date,
    parse_schedule_weekdays,
)
from app.services.timezone_utils import datetime_to_user_date, get_user_today

router = APIRouter(prefix="/api", tags=["calendar"])


def _parse_iso_date(date_str: str) -> date:
    try:
        return date.fromisoformat(date_str)
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid date format '{date_str}'. Expected YYYY-MM-DD.",
        ) from error


def _validate_year_month(year: int, month: int | None = None) -> None:
    if year < 1970 or year > 2100:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Year must be between 1970 and 2100.",
        )
    if month is not None and (month < 1 or month > 12):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Month must be between 1 and 12.",
        )


def _fetch_all_user_habits_and_rules(
    db: Session,
    current_user: User,
) -> tuple[list[Habit], list[HabitScheduleRule], dict[int, HabitScheduleRule]]:
    all_habits = (
        db.query(Habit)
        .filter(Habit.user_id == current_user.id)
        .order_by(Habit.created_at.asc(), Habit.id.asc())
        .all()
    )
    earliest_log_rows = (
        db.query(HabitLog.habit_id, func.min(HabitLog.log_date))
        .filter(HabitLog.user_id == current_user.id, HabitLog.completed.is_(True))
        .group_by(HabitLog.habit_id)
        .all()
    )
    earliest_log_by_habit: dict[int, date] = {
        habit_id_val: min_date_val
        for habit_id_val, min_date_val in earliest_log_rows
        if min_date_val is not None
    }

    rules: list[HabitScheduleRule] = []
    rule_by_id: dict[int, HabitScheduleRule] = {}

    for habit in all_habits:
        created_local_date = datetime_to_user_date(habit.created_at, current_user.timezone)
        earliest_logged = earliest_log_by_habit.get(habit.id)
        effective_start = (
            min(created_local_date, earliest_logged)
            if earliest_logged is not None
            else created_local_date
        )
        is_habit_archived = bool(habit.is_archived or not habit.is_active)
        rule = HabitScheduleRule(
            habit_id=habit.id,
            schedule_weekdays=parse_schedule_weekdays(habit.schedule_days),
            effective_start_date=effective_start,
            is_archived=is_habit_archived,
            archived_at=habit.archived_at,
        )
        rules.append(rule)
        rule_by_id[habit.id] = rule

    return all_habits, rules, rule_by_id


def _fetch_completed_map(
    db: Session,
    user_id: int,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict[date, set[int]]:
    query = db.query(HabitLog.log_date, HabitLog.habit_id).filter(
        HabitLog.user_id == user_id,
        HabitLog.completed.is_(True),
    )
    if start_date is not None:
        query = query.filter(HabitLog.log_date >= start_date)
    if end_date is not None:
        query = query.filter(HabitLog.log_date <= end_date)

    completed_by_date: dict[date, set[int]] = defaultdict(set)
    for log_date_value, habit_id_value in query.all():
        completed_by_date[log_date_value].add(habit_id_value)
    return completed_by_date


@router.get("/calendar/year/{year}", response_model=YearCalendarResponse)
def get_year_calendar(
    year: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> YearCalendarResponse:
    _validate_year_month(year)
    user_today = get_user_today(current_user.timezone)
    all_habits, habit_rules, _ = _fetch_all_user_habits_and_rules(db, current_user)
    active_habits_count = sum(
        1 for habit in all_habits if not habit.is_archived and habit.is_active
    )

    completed_by_date = _fetch_completed_map(
        db,
        current_user.id,
        date(year, 1, 1),
        date(year, 12, 31),
    )

    yearly_percent, month_percentages, months_raw, day_statuses = calculate_yearly_summary(
        year,
        habit_rules,
        completed_by_date,
        user_today,
    )

    return YearCalendarResponse(
        year=year,
        yearly_progress_percent=yearly_percent,
        active_habits_count=active_habits_count,
        month_percentages=month_percentages,
        months=[MonthProgressSummary(**month_item) for month_item in months_raw],  # type: ignore[arg-type]
        day_statuses=day_statuses,
    )


@router.get("/calendar/month/{year}/{month}", response_model=MonthCalendarResponse)
def get_month_calendar(
    year: int,
    month: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MonthCalendarResponse:
    _validate_year_month(year, month)
    user_today = get_user_today(current_user.timezone)
    all_habits, habit_rules, _ = _fetch_all_user_habits_and_rules(db, current_user)
    active_habits_count = sum(
        1 for habit in all_habits if not habit.is_archived and habit.is_active
    )

    all_completed_by_date = _fetch_completed_map(db, current_user.id)
    _, last_day_of_month = calendar.monthrange(year, month)
    month_start = date(year, month, 1)
    month_end = date(year, month, last_day_of_month)
    month_completed_by_date = {
        log_day: habit_ids
        for log_day, habit_ids in all_completed_by_date.items()
        if month_start <= log_day <= month_end
    }

    monthly_percent, _, _, per_day_raw = calculate_monthly_summary(
        year,
        month,
        habit_rules,
        month_completed_by_date,
        user_today,
    )

    current_streak, longest_streak = calculate_streaks(
        habit_rules,
        all_completed_by_date,
        user_today,
    )

    return MonthCalendarResponse(
        year=year,
        month=month,
        monthly_progress_percent=monthly_percent,
        current_streak=current_streak,
        longest_streak=longest_streak,
        active_habits_count=active_habits_count,
        days={
            date_key: DayProgressSummary(**day_summary)  # type: ignore[arg-type]
            for date_key, day_summary in per_day_raw.items()
        },
    )


@router.get("/calendar/week/{date_str}", response_model=WeekCalendarResponse)
def get_week_calendar(
    date_str: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> WeekCalendarResponse:
    target_date = _parse_iso_date(date_str)
    user_today = get_user_today(current_user.timezone)
    week_start, week_end, week_dates = get_week_bounds(target_date)

    all_habits, _, rule_by_id = _fetch_all_user_habits_and_rules(db, current_user)
    active_habits = [
        habit for habit in all_habits if not habit.is_archived and habit.is_active
    ]
    active_rules = [rule_by_id[habit.id] for habit in active_habits]

    completed_rows = (
        db.query(HabitLog.habit_id, HabitLog.log_date)
        .filter(
            HabitLog.user_id == current_user.id,
            HabitLog.completed.is_(True),
            HabitLog.log_date >= week_start,
            HabitLog.log_date <= week_end,
        )
        .all()
    )
    completed_pairs = {(habit_id_val, log_date_val) for habit_id_val, log_date_val in completed_rows}

    grid_by_habit, scheduled_mask_by_habit, weekly_percent = calculate_weekly_matrix(
        active_rules,
        week_dates,
        completed_pairs,
    )

    habit_rows: list[WeeklyHabitProgress] = []
    for habit in active_habits:
        daily_flags = grid_by_habit.get(habit.id, [False] * 7)
        scheduled_mask = scheduled_mask_by_habit.get(habit.id, [True] * 7)
        scheduled_days_count = sum(1 for is_due in scheduled_mask if is_due)
        completed_days = sum(1 for is_done in daily_flags if is_done)
        denominator = max(scheduled_days_count, completed_days)
        habit_rows.append(
            WeeklyHabitProgress(
                habit_id=habit.id,
                name=habit.name,
                category=habit.category,
                schedule_days=parse_schedule_days_string(habit.schedule_days),
                scheduled_mask=scheduled_mask,
                days=daily_flags,
                completed_days=completed_days,
                total_days=denominator,
                ratio=f"{completed_days}/{denominator}",
                percent=calculate_percentage(completed_days, denominator),
            )
        )

    return WeekCalendarResponse(
        reference_date=target_date.isoformat(),
        today_date=user_today.isoformat(),
        start_date=week_start.isoformat(),
        end_date=week_end.isoformat(),
        week_dates=[day_item.isoformat() for day_item in week_dates],
        weekly_progress_percent=weekly_percent,
        habits=habit_rows,
    )


@router.get("/calendar/day/{date_str}", response_model=DayCalendarResponse)
def get_day_calendar(
    date_str: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DayCalendarResponse:
    target_date = _parse_iso_date(date_str)
    user_today = get_user_today(current_user.timezone)
    is_today = target_date == user_today

    all_habits, habit_rules, rule_by_id = _fetch_all_user_habits_and_rules(db, current_user)

    logs_on_date = (
        db.query(HabitLog)
        .filter(HabitLog.user_id == current_user.id, HabitLog.log_date == target_date)
        .all()
    )
    log_by_habit_id = {log_entry.habit_id: log_entry for log_entry in logs_on_date}

    checklist_items: list[DailyHabitChecklistItem] = []
    for habit in all_habits:
        rule = rule_by_id[habit.id]
        matched_log = log_by_habit_id.get(habit.id)
        is_habit_archived = rule.is_archived

        if is_habit_archived:
            # Hide archived habits from today and future checklists; show on past dates
            # only when active on that historical date or when a historical log exists.
            if target_date >= user_today:
                continue
            was_active_then = is_habit_active_on_date(rule, target_date)
            has_historical_log = matched_log is not None and (
                matched_log.completed
                or bool(matched_log.note)
                or bool(matched_log.doc_link)
            )
            if not was_active_then and not has_historical_log:
                continue

        if target_date >= user_today:
            is_scheduled_for_day = target_date.weekday() in rule.schedule_weekdays
        else:
            is_scheduled_for_day = is_habit_due_on_date(rule, target_date)

        checklist_items.append(
            DailyHabitChecklistItem(
                habit_id=habit.id,
                name=habit.name,
                category=habit.category,
                schedule_days=parse_schedule_days_string(habit.schedule_days),
                is_scheduled=is_scheduled_for_day,
                is_active=not is_habit_archived,
                is_archived=is_habit_archived,
                completed=matched_log.completed if matched_log is not None else False,
                doc_link=matched_log.doc_link if matched_log is not None else None,
                note=matched_log.note if matched_log is not None else None,
            )
        )

    completed_habit_ids = {
        log_entry.habit_id for log_entry in logs_on_date if log_entry.completed
    }
    completed_count, total_count, daily_percent, _ = calculate_scheduled_daily_tally(
        habit_rules,
        target_date,
        completed_habit_ids,
        user_today,
    )

    return DayCalendarResponse(
        date=target_date.isoformat(),
        today_date=user_today.isoformat(),
        is_today=is_today,
        is_locked=not is_today,
        daily_progress_percent=daily_percent,
        completed_count=completed_count,
        total_count=total_count,
        habits=checklist_items,
    )


@router.put("/logs", response_model=LogUpsertResponse)
def upsert_habit_log(
    payload: LogUpsertRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> LogUpsertResponse:
    habit = (
        db.query(Habit)
        .filter(Habit.id == payload.habit_id, Habit.user_id == current_user.id)
        .first()
    )
    if habit is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Habit not found.")

    existing_log = (
        db.query(HabitLog)
        .filter(
            HabitLog.user_id == current_user.id,
            HabitLog.habit_id == payload.habit_id,
            HabitLog.log_date == payload.log_date,
        )
        .first()
    )

    user_today = get_user_today(current_user.timezone)
    if payload.log_date != user_today:
        existing_completed = existing_log.completed if existing_log is not None else False
        if payload.completed != existing_completed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Checkboxes can only be changed for today",
            )

    if existing_log is None:
        existing_log = HabitLog(
            user_id=current_user.id,
            habit_id=payload.habit_id,
            log_date=payload.log_date,
            completed=payload.completed,
            doc_link=payload.doc_link,
            note=payload.note,
        )
        db.add(existing_log)
    else:
        existing_log.completed = payload.completed
        # Only overwrite doc_link or note when explicitly sent so toggling completion
        # from the weekly matrix preserves existing notes and links.
        if "doc_link" in payload.model_fields_set:
            existing_log.doc_link = payload.doc_link
        if "note" in payload.model_fields_set:
            existing_log.note = payload.note

    db.commit()
    db.refresh(existing_log)

    _, habit_rules, _ = _fetch_all_user_habits_and_rules(db, current_user)
    completed_ids_on_day = {
        row[0]
        for row in db.query(HabitLog.habit_id)
        .filter(
            HabitLog.user_id == current_user.id,
            HabitLog.log_date == payload.log_date,
            HabitLog.completed.is_(True),
        )
        .all()
    }
    completed_count, total_count, daily_percent, _ = calculate_scheduled_daily_tally(
        habit_rules,
        payload.log_date,
        completed_ids_on_day,
        user_today,
    )

    return LogUpsertResponse(
        log=HabitLogRead.model_validate(existing_log),
        daily_progress_percent=daily_percent,
        completed_count=completed_count,
        total_count=total_count,
    )
