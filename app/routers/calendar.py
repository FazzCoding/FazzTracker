import calendar
from collections import defaultdict
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import assert_not_demo_write, get_current_user, get_db
from app.models import DailyCheckin, Habit, HabitLog, User
from app.schemas import (
    DailyCheckinRead,
    DailyCheckinUpsertRequest,
    DailyHabitChecklistItem,
    DayCalendarResponse,
    DayProgressSummary,
    HabitLogRead,
    LogUpsertRequest,
    LogUpsertResponse,
    MONTHLY_SKIP_DATE_LIMIT,
    MonthCalendarResponse,
    MonthProgressSummary,
    ROUTINE_GROUP_ORDER,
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
    get_completion_status,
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


def _sort_habits_for_display(habits: list[Habit]) -> list[Habit]:
    return sorted(
        habits,
        key=lambda item: (
            ROUTINE_GROUP_ORDER.get((item.routine_group or "anytime").lower(), 3),
            item.sort_order or 0,
            item.id,
        ),
    )


def _fetch_all_user_habits_and_rules(
    db: Session,
    current_user: User,
) -> tuple[list[Habit], list[HabitScheduleRule], dict[int, HabitScheduleRule]]:
    raw_habits = (
        db.query(Habit)
        .filter(Habit.user_id == current_user.id)
        .all()
    )
    all_habits = _sort_habits_for_display(raw_habits)
    earliest_log_rows = (
        db.query(HabitLog.habit_id, func.min(HabitLog.log_date))
        .filter(
            HabitLog.user_id == current_user.id,
            (HabitLog.completed.is_(True))
            | (HabitLog.is_skipped.is_(True))
            | (HabitLog.progress_value > 0),
        )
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


def _fetch_skipped_map(
    db: Session,
    user_id: int,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict[date, set[int]]:
    query = db.query(HabitLog.log_date, HabitLog.habit_id).filter(
        HabitLog.user_id == user_id,
        HabitLog.is_skipped.is_(True),
    )
    if start_date is not None:
        query = query.filter(HabitLog.log_date >= start_date)
    if end_date is not None:
        query = query.filter(HabitLog.log_date <= end_date)

    skipped_by_date: dict[date, set[int]] = defaultdict(set)
    for log_date_value, habit_id_value in query.all():
        skipped_by_date[log_date_value].add(habit_id_value)
    return skipped_by_date


def _get_skipped_dates_in_month(
    db: Session,
    user_id: int,
    year: int,
    month: int,
) -> set[date]:
    _, last_day = calendar.monthrange(year, month)
    month_start = date(year, month, 1)
    month_end = date(year, month, last_day)
    rows = (
        db.query(HabitLog.log_date)
        .filter(
            HabitLog.user_id == user_id,
            HabitLog.is_skipped.is_(True),
            HabitLog.log_date >= month_start,
            HabitLog.log_date <= month_end,
        )
        .distinct()
        .all()
    )
    return {row[0] for row in rows}


@router.get("/calendar/year/{year}", response_model=YearCalendarResponse)
def get_year_calendar(
    year: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> YearCalendarResponse:
    _validate_year_month(year)
    user_today = get_user_today(current_user.timezone, current_user.day_cutoff_hour)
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
    user_today = get_user_today(current_user.timezone, current_user.day_cutoff_hour)
    all_habits, habit_rules, _ = _fetch_all_user_habits_and_rules(db, current_user)
    active_habits_count = sum(
        1 for habit in all_habits if not habit.is_archived and habit.is_active
    )

    all_completed_by_date = _fetch_completed_map(db, current_user.id)
    all_skipped_by_date = _fetch_skipped_map(db, current_user.id)
    _, last_day_of_month = calendar.monthrange(year, month)
    month_start = date(year, month, 1)
    month_end = date(year, month, last_day_of_month)
    month_completed_by_date = {
        log_day: habit_ids
        for log_day, habit_ids in all_completed_by_date.items()
        if month_start <= log_day <= month_end
    }
    skips_used_month = sum(
        1
        for log_day, skipped_ids in all_skipped_by_date.items()
        if skipped_ids and month_start <= log_day <= month_end
    )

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
        all_skipped_by_date,
    )

    return MonthCalendarResponse(
        year=year,
        month=month,
        monthly_progress_percent=monthly_percent,
        current_streak=current_streak,
        longest_streak=longest_streak,
        active_habits_count=active_habits_count,
        skips_used_month=skips_used_month,
        skips_limit_month=MONTHLY_SKIP_DATE_LIMIT,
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
    user_today = get_user_today(current_user.timezone, current_user.day_cutoff_hour)
    week_start, week_end, week_dates = get_week_bounds(target_date)

    all_habits, _, rule_by_id = _fetch_all_user_habits_and_rules(db, current_user)
    active_habits = [
        habit for habit in all_habits if not habit.is_archived and habit.is_active
    ]
    active_rules = [rule_by_id[habit.id] for habit in active_habits]

    week_logs = (
        db.query(HabitLog)
        .filter(
            HabitLog.user_id == current_user.id,
            HabitLog.log_date >= week_start,
            HabitLog.log_date <= week_end,
        )
        .all()
    )
    completed_pairs = {
        (entry.habit_id, entry.log_date)
        for entry in week_logs
        if entry.completed
    }
    log_lookup = {(entry.habit_id, entry.log_date): entry for entry in week_logs}

    grid_by_habit, scheduled_mask_by_habit, weekly_percent = calculate_weekly_matrix(
        active_rules,
        week_dates,
        completed_pairs,
    )

    habit_rows: list[WeeklyHabitProgress] = []
    for habit in active_habits:
        daily_flags = grid_by_habit.get(habit.id, [False] * 7)
        scheduled_mask = scheduled_mask_by_habit.get(habit.id, [True] * 7)
        day_progress_values: list[int] = []
        day_skipped_flags: list[bool] = []
        for day_val in week_dates:
            cell_log = log_lookup.get((habit.id, day_val))
            if cell_log is None:
                day_progress_values.append(0)
                day_skipped_flags.append(False)
            else:
                resolved_prog = (
                    cell_log.progress_value
                    if cell_log.progress_value > 0
                    else (max(1, habit.target_value) if cell_log.completed else 0)
                )
                day_progress_values.append(0 if cell_log.is_skipped else resolved_prog)
                day_skipped_flags.append(bool(cell_log.is_skipped))

        scheduled_days_count = sum(1 for is_due in scheduled_mask if is_due)
        completed_days = sum(1 for is_done in daily_flags if is_done)
        extra_unscheduled_completed = sum(
            1
            for is_due, is_done in zip(scheduled_mask, daily_flags)
            if not is_due and is_done
        )
        denominator = scheduled_days_count + extra_unscheduled_completed
        normalized_group = (
            habit.routine_group
            if habit.routine_group in ROUTINE_GROUP_ORDER
            else "anytime"
        )
        habit_rows.append(
            WeeklyHabitProgress(
                habit_id=habit.id,
                name=habit.name,
                category=habit.category,
                routine_group=normalized_group,  # type: ignore[arg-type]
                sort_order=habit.sort_order or 0,
                target_value=max(1, habit.target_value or 1),
                target_unit=habit.target_unit,
                schedule_days=parse_schedule_days_string(habit.schedule_days),
                scheduled_mask=scheduled_mask,
                days=daily_flags,
                day_progress_values=day_progress_values,
                day_skipped_flags=day_skipped_flags,
                completed_days=completed_days,
                total_days=denominator,
                ratio=f"{completed_days}/{denominator}",
                percent=calculate_percentage(completed_days, denominator),
            )
        )

    daily_summaries: list[DayProgressSummary] = []
    for day_index, day_value in enumerate(week_dates):
        done_count = 0
        due_count = 0
        for row in habit_rows:
            is_due_slot = row.scheduled_mask[day_index]
            is_done_slot = row.days[day_index]
            if is_due_slot:
                due_count += 1
                if is_done_slot:
                    done_count += 1
            elif is_done_slot:
                due_count += 1
                done_count += 1

        day_percent = calculate_percentage(done_count, due_count)
        daily_summaries.append(
            DayProgressSummary(
                date=day_value.isoformat(),
                completed=done_count,
                total=due_count,
                percent=day_percent,
                status=get_completion_status(done_count, due_count),
            )
        )

    skips_used_month = len(
        _get_skipped_dates_in_month(db, current_user.id, target_date.year, target_date.month)
    )

    return WeekCalendarResponse(
        reference_date=target_date.isoformat(),
        today_date=user_today.isoformat(),
        start_date=week_start.isoformat(),
        end_date=week_end.isoformat(),
        week_dates=[day_item.isoformat() for day_item in week_dates],
        weekly_progress_percent=weekly_percent,
        skips_used_month=skips_used_month,
        skips_limit_month=MONTHLY_SKIP_DATE_LIMIT,
        daily_summaries=daily_summaries,
        habits=habit_rows,
    )


@router.get("/calendar/day/{date_str}", response_model=DayCalendarResponse)
def get_day_calendar(
    date_str: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DayCalendarResponse:
    target_date = _parse_iso_date(date_str)
    user_today = get_user_today(current_user.timezone, current_user.day_cutoff_hour)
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
                or matched_log.is_skipped
                or (matched_log.progress_value or 0) > 0
                or bool(matched_log.note)
                or bool(matched_log.doc_link)
            )
            if not was_active_then and not has_historical_log:
                continue

        if target_date >= user_today:
            is_scheduled_for_day = target_date.weekday() in rule.schedule_weekdays
        else:
            is_scheduled_for_day = is_habit_due_on_date(rule, target_date)

        target_val = max(1, habit.target_value or 1)
        is_log_skipped = bool(matched_log.is_skipped) if matched_log is not None else False
        is_log_completed = (
            False
            if is_log_skipped
            else (bool(matched_log.completed) if matched_log is not None else False)
        )
        raw_progress = matched_log.progress_value if matched_log is not None else 0
        if is_log_skipped:
            resolved_progress = 0
        elif raw_progress > 0:
            resolved_progress = raw_progress
        else:
            resolved_progress = target_val if is_log_completed else 0

        normalized_group = (
            habit.routine_group
            if habit.routine_group in ROUTINE_GROUP_ORDER
            else "anytime"
        )

        checklist_items.append(
            DailyHabitChecklistItem(
                habit_id=habit.id,
                name=habit.name,
                category=habit.category,
                routine_group=normalized_group,  # type: ignore[arg-type]
                sort_order=habit.sort_order or 0,
                target_value=target_val,
                target_unit=habit.target_unit,
                schedule_days=parse_schedule_days_string(habit.schedule_days),
                is_scheduled=is_scheduled_for_day,
                is_active=not is_habit_archived,
                is_archived=is_habit_archived,
                completed=is_log_completed,
                progress_value=resolved_progress,
                is_skipped=is_log_skipped,
                doc_link=matched_log.doc_link if matched_log is not None else None,
                note=matched_log.note if matched_log is not None else None,
            )
        )

    completed_habit_ids = {
        log_entry.habit_id
        for log_entry in logs_on_date
        if log_entry.completed and not log_entry.is_skipped
    }
    completed_count, total_count, daily_percent, _ = calculate_scheduled_daily_tally(
        habit_rules,
        target_date,
        completed_habit_ids,
        user_today,
    )

    skips_used_month = len(
        _get_skipped_dates_in_month(db, current_user.id, target_date.year, target_date.month)
    )
    checkin_record = (
        db.query(DailyCheckin)
        .filter(
            DailyCheckin.user_id == current_user.id,
            DailyCheckin.checkin_date == target_date,
        )
        .first()
    )

    return DayCalendarResponse(
        date=target_date.isoformat(),
        today_date=user_today.isoformat(),
        is_today=is_today,
        is_locked=(not is_today) and (not current_user.is_admin),
        daily_progress_percent=daily_percent,
        completed_count=completed_count,
        total_count=total_count,
        skips_used_month=skips_used_month,
        skips_limit_month=MONTHLY_SKIP_DATE_LIMIT,
        checkin=(
            DailyCheckinRead.model_validate(checkin_record)
            if checkin_record is not None
            else None
        ),
        habits=checklist_items,
    )


def _resolve_next_log_state(
    habit: Habit,
    existing_log: HabitLog | None,
    payload: LogUpsertRequest,
) -> tuple[bool, int, bool]:
    target_val = max(1, habit.target_value or 1)
    prev_completed = bool(existing_log.completed) if existing_log is not None else False
    prev_skipped = bool(existing_log.is_skipped) if existing_log is not None else False
    if existing_log is None:
        prev_progress = 0
    elif prev_skipped:
        prev_progress = 0
    elif (existing_log.progress_value or 0) > 0:
        prev_progress = int(existing_log.progress_value)
    else:
        prev_progress = target_val if prev_completed else 0

    fields_set = payload.model_fields_set
    has_explicit_skip = "is_skipped" in fields_set and payload.is_skipped is not None
    has_explicit_progress = (
        "progress_value" in fields_set and payload.progress_value is not None
    )
    has_explicit_completed = (
        "completed" in fields_set and payload.completed is not None
    )

    if has_explicit_skip:
        next_is_skipped = bool(payload.is_skipped)
    elif (has_explicit_completed and payload.completed) or (
        has_explicit_progress and (payload.progress_value or 0) > 0
    ):
        next_is_skipped = False
    else:
        next_is_skipped = prev_skipped

    if next_is_skipped:
        return False, 0, True

    if target_val > 1:
        if has_explicit_progress:
            next_progress = max(0, int(payload.progress_value or 0))
            next_completed = next_progress >= target_val
        elif has_explicit_completed:
            if payload.completed:
                next_progress = max(prev_progress, target_val)
                next_completed = True
            else:
                next_progress = 0
                next_completed = False
        elif prev_skipped and has_explicit_skip:
            next_progress = 0
            next_completed = False
        else:
            next_progress = prev_progress
            next_completed = next_progress >= target_val
    else:
        if has_explicit_completed:
            next_completed = bool(payload.completed)
            next_progress = 1 if next_completed else 0
        elif has_explicit_progress:
            next_progress = 1 if int(payload.progress_value or 0) >= 1 else 0
            next_completed = next_progress >= 1
        elif prev_skipped and has_explicit_skip:
            next_completed = False
            next_progress = 0
        else:
            next_completed = prev_completed
            next_progress = 1 if next_completed else 0

    return next_completed, next_progress, False


@router.put("/logs", response_model=LogUpsertResponse)
def upsert_habit_log(
    payload: LogUpsertRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> LogUpsertResponse:
    assert_not_demo_write(current_user)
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

    prev_completed = bool(existing_log.completed) if existing_log is not None else False
    prev_skipped = bool(existing_log.is_skipped) if existing_log is not None else False
    target_val = max(1, habit.target_value or 1)
    if existing_log is None or prev_skipped:
        prev_progress = 0
    elif (existing_log.progress_value or 0) > 0:
        prev_progress = int(existing_log.progress_value)
    else:
        prev_progress = target_val if prev_completed else 0

    next_completed, next_progress, next_skipped = _resolve_next_log_state(
        habit,
        existing_log,
        payload,
    )

    user_today = get_user_today(current_user.timezone, current_user.day_cutoff_hour)
    if not current_user.is_admin and payload.log_date != user_today:
        if (
            next_completed != prev_completed
            or next_progress != prev_progress
            or next_skipped != prev_skipped
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Checkboxes, counters, and skips can only be changed for today",
            )

    if next_skipped and not prev_skipped:
        skipped_dates_in_month = _get_skipped_dates_in_month(
            db,
            current_user.id,
            payload.log_date.year,
            payload.log_date.month,
        )
        if (
            payload.log_date not in skipped_dates_in_month
            and len(skipped_dates_in_month) >= MONTHLY_SKIP_DATE_LIMIT
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Monthly streak freeze limit reached "
                    f"({MONTHLY_SKIP_DATE_LIMIT} excused dates per month)."
                ),
            )

    if existing_log is None:
        existing_log = HabitLog(
            user_id=current_user.id,
            habit_id=payload.habit_id,
            log_date=payload.log_date,
            completed=next_completed,
            progress_value=next_progress,
            is_skipped=next_skipped,
            doc_link=payload.doc_link,
            note=payload.note,
        )
        db.add(existing_log)
    else:
        existing_log.completed = next_completed
        existing_log.progress_value = next_progress
        existing_log.is_skipped = next_skipped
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
            HabitLog.is_skipped.is_(False),
        )
        .all()
    }
    completed_count, total_count, daily_percent, _ = calculate_scheduled_daily_tally(
        habit_rules,
        payload.log_date,
        completed_ids_on_day,
        user_today,
    )
    updated_skips_used = len(
        _get_skipped_dates_in_month(
            db,
            current_user.id,
            payload.log_date.year,
            payload.log_date.month,
        )
    )

    return LogUpsertResponse(
        log=HabitLogRead.model_validate(existing_log),
        daily_progress_percent=daily_percent,
        completed_count=completed_count,
        total_count=total_count,
        skips_used_month=updated_skips_used,
        skips_limit_month=MONTHLY_SKIP_DATE_LIMIT,
    )


@router.get("/checkins/{date_str}", response_model=DailyCheckinRead)
def get_daily_checkin(
    date_str: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DailyCheckinRead:
    target_date = _parse_iso_date(date_str)
    checkin = (
        db.query(DailyCheckin)
        .filter(
            DailyCheckin.user_id == current_user.id,
            DailyCheckin.checkin_date == target_date,
        )
        .first()
    )
    if checkin is None:
        return DailyCheckinRead(checkin_date=target_date, mood=None, energy=None, updated_at=None)
    return DailyCheckinRead.model_validate(checkin)


@router.put("/checkins/{date_str}", response_model=DailyCheckinRead)
def upsert_daily_checkin(
    date_str: str,
    payload: DailyCheckinUpsertRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DailyCheckinRead:
    assert_not_demo_write(current_user)
    target_date = _parse_iso_date(date_str)
    user_today = get_user_today(current_user.timezone, current_user.day_cutoff_hour)

    if not current_user.is_admin and target_date > user_today:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Daily check-ins cannot be recorded for future dates.",
        )

    existing_checkin = (
        db.query(DailyCheckin)
        .filter(
            DailyCheckin.user_id == current_user.id,
            DailyCheckin.checkin_date == target_date,
        )
        .first()
    )

    if existing_checkin is None:
        existing_checkin = DailyCheckin(
            user_id=current_user.id,
            checkin_date=target_date,
            mood=payload.mood,
            energy=payload.energy,
        )
        db.add(existing_checkin)
    else:
        if "mood" in payload.model_fields_set:
            existing_checkin.mood = payload.mood
        if "energy" in payload.model_fields_set:
            existing_checkin.energy = payload.energy

    db.commit()
    db.refresh(existing_checkin)
    return DailyCheckinRead.model_validate(existing_checkin)
