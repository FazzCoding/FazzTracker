import calendar
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

CompletionStatus = Literal["none", "partial", "full"]
HeatmapCellStatus = Literal["done", "partial", "skipped", "missed", "rest", "future"]
ALL_WEEKDAYS: frozenset[int] = frozenset({0, 1, 2, 3, 4, 5, 6})
SHORT_WEEKDAY_LABELS: tuple[str, ...] = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


@dataclass(frozen=True)
class HabitScheduleRule:
    habit_id: int
    schedule_weekdays: frozenset[int]
    effective_start_date: date
    is_archived: bool = False
    archived_at: date | None = None


def parse_schedule_weekdays(raw_schedule: str) -> frozenset[int]:
    cleaned = (raw_schedule or "").strip()
    if not cleaned:
        return ALL_WEEKDAYS
    weekdays: set[int] = set()
    for part in cleaned.split(","):
        token = part.strip()
        if token.isdigit():
            day_num = int(token)
            if 0 <= day_num <= 6:
                weekdays.add(day_num)
    return frozenset(weekdays) if weekdays else ALL_WEEKDAYS


def calculate_percentage(completed_count: int, total_count: int) -> float:
    if total_count <= 0:
        return 0.0
    return round(min(100.0, (completed_count / total_count) * 100.0), 1)


def get_completion_status(completed_count: int, total_count: int) -> CompletionStatus:
    if total_count <= 0 or completed_count <= 0:
        return "none"
    if completed_count >= total_count:
        return "full"
    return "partial"


def is_habit_active_on_date(rule: HabitScheduleRule, target_date: date) -> bool:
    if target_date < rule.effective_start_date:
        return False
    if rule.is_archived:
        if rule.archived_at is None or target_date >= rule.archived_at:
            return False
    return True


def is_habit_due_on_date(rule: HabitScheduleRule, target_date: date) -> bool:
    return is_habit_active_on_date(rule, target_date) and (
        target_date.weekday() in rule.schedule_weekdays
    )


def get_due_habit_ids_for_date(
    habit_rules: list[HabitScheduleRule],
    target_date: date,
) -> set[int]:
    return {
        rule.habit_id
        for rule in habit_rules
        if is_habit_due_on_date(rule, target_date)
    }


def calculate_scheduled_daily_tally(
    habit_rules: list[HabitScheduleRule],
    target_date: date,
    completed_habit_ids_on_day: set[int],
    reference_today: date,
) -> tuple[int, int, float, CompletionStatus]:
    due_habit_ids = get_due_habit_ids_for_date(habit_rules, target_date)

    if target_date >= reference_today:
        # Hide archived habits from today and future tallies even if checked before archiving.
        unarchived_ids = {rule.habit_id for rule in habit_rules if not rule.is_archived}
        effective_completed_ids = completed_habit_ids_on_day & unarchived_ids
        due_completed_count = len(due_habit_ids & effective_completed_ids)
        extra_completed_count = len(effective_completed_ids - due_habit_ids)
    else:
        # Preserve any historical completed logs on past dates regardless of later schedule/archive edits.
        due_completed_count = len(due_habit_ids & completed_habit_ids_on_day)
        extra_completed_count = len(completed_habit_ids_on_day - due_habit_ids)

    completed_count = due_completed_count + extra_completed_count
    total_count = len(due_habit_ids) + extra_completed_count
    progress_percent = calculate_percentage(completed_count, total_count)
    status = get_completion_status(completed_count, total_count)
    return completed_count, total_count, progress_percent, status


def get_week_bounds(target_date: date) -> tuple[date, date, list[date]]:
    # Python weekday() maps Monday=0..Sunday=6; shift so Sunday=0..Saturday=6.
    days_since_sunday = (target_date.weekday() + 1) % 7
    week_start = target_date - timedelta(days=days_since_sunday)
    week_dates = [week_start + timedelta(days=day_offset) for day_offset in range(7)]
    return week_start, week_dates[-1], week_dates


def calculate_weekly_matrix(
    active_rules: list[HabitScheduleRule],
    week_dates: list[date],
    completed_pairs: set[tuple[int, date]],
) -> tuple[dict[int, list[bool]], dict[int, list[bool]], float]:
    grid_by_habit: dict[int, list[bool]] = {}
    scheduled_mask_by_habit: dict[int, list[bool]] = {}
    completed_scheduled_slots = 0
    total_scheduled_slots = 0

    for rule in active_rules:
        scheduled_mask = [current_date.weekday() in rule.schedule_weekdays for current_date in week_dates]
        daily_flags = [(rule.habit_id, current_date) in completed_pairs for current_date in week_dates]
        scheduled_mask_by_habit[rule.habit_id] = scheduled_mask
        grid_by_habit[rule.habit_id] = daily_flags

        for is_due, is_completed in zip(scheduled_mask, daily_flags):
            if is_due:
                total_scheduled_slots += 1
                if is_completed:
                    completed_scheduled_slots += 1
            elif is_completed:
                total_scheduled_slots += 1
                completed_scheduled_slots += 1

    weekly_percent = calculate_percentage(completed_scheduled_slots, total_scheduled_slots)
    return grid_by_habit, scheduled_mask_by_habit, weekly_percent


def calculate_monthly_summary(
    year: int,
    month: int,
    habit_rules: list[HabitScheduleRule],
    completed_by_date: dict[date, set[int]],
    reference_today: date,
) -> tuple[float, int, int, dict[str, dict[str, object]]]:
    _, days_in_month = calendar.monthrange(year, month)
    monthly_completed = 0
    monthly_total = 0
    per_day_map: dict[str, dict[str, object]] = {}

    for day_number in range(1, days_in_month + 1):
        current_date = date(year, month, day_number)
        completed_ids = completed_by_date.get(current_date, set())
        completed_count, total_count, percent, status = calculate_scheduled_daily_tally(
            habit_rules,
            current_date,
            completed_ids,
            reference_today,
        )
        monthly_completed += completed_count
        monthly_total += total_count
        date_key = current_date.isoformat()
        per_day_map[date_key] = {
            "date": date_key,
            "completed": completed_count,
            "total": total_count,
            "percent": percent,
            "status": status,
        }

    monthly_percent = calculate_percentage(monthly_completed, monthly_total)
    return monthly_percent, monthly_completed, monthly_total, per_day_map


def calculate_yearly_summary(
    year: int,
    habit_rules: list[HabitScheduleRule],
    completed_by_date: dict[date, set[int]],
    reference_today: date,
) -> tuple[float, dict[int, float], list[dict[str, object]], dict[str, CompletionStatus]]:
    yearly_completed = 0
    yearly_total = 0
    month_percentages: dict[int, float] = {}
    months_summary: list[dict[str, object]] = []
    day_statuses: dict[str, CompletionStatus] = {}

    for month_number in range(1, 13):
        monthly_percent, monthly_completed, monthly_total, per_day_map = calculate_monthly_summary(
            year,
            month_number,
            habit_rules,
            completed_by_date,
            reference_today,
        )
        yearly_completed += monthly_completed
        yearly_total += monthly_total
        month_percentages[month_number] = monthly_percent
        months_summary.append(
            {
                "month": month_number,
                "progress_percent": monthly_percent,
                "completed_count": monthly_completed,
                "total_count": monthly_total,
            }
        )
        for date_key, day_info in per_day_map.items():
            day_statuses[date_key] = day_info["status"]  # type: ignore[assignment]

    yearly_percent = calculate_percentage(yearly_completed, yearly_total)
    return yearly_percent, month_percentages, months_summary, day_statuses


def calculate_streaks(
    habit_rules: list[HabitScheduleRule],
    completed_by_date: dict[date, set[int]],
    reference_date: date,
    skipped_by_date: dict[date, set[int]] | None = None,
) -> tuple[int, int]:
    # Rest days and excused skip dates do not increment or break a streak;
    # only missed past scheduled days without completions or skips reset running_streak.
    non_empty_completed_dates = [
        log_day
        for log_day, completed_ids in completed_by_date.items()
        if completed_ids and log_day <= reference_date
    ]
    if not non_empty_completed_dates:
        return 0, 0

    candidate_starts = [min(non_empty_completed_dates)]
    for rule in habit_rules:
        if rule.effective_start_date <= reference_date:
            candidate_starts.append(rule.effective_start_date)
    earliest_date = min(candidate_starts)
    sweep_end = reference_date

    running_streak = 0
    longest_streak = 0
    current_streak = 0

    cursor_date = earliest_date
    while cursor_date <= sweep_end:
        due_ids = get_due_habit_ids_for_date(habit_rules, cursor_date)
        completed_ids = completed_by_date.get(cursor_date, set())
        skipped_ids = skipped_by_date.get(cursor_date, set()) if skipped_by_date else set()

        if cursor_date >= reference_date:
            unarchived_ids = {rule.habit_id for rule in habit_rules if not rule.is_archived}
            completed_ids = completed_ids & unarchived_ids
            skipped_ids = skipped_ids & unarchived_ids

        if due_ids:
            if due_ids & completed_ids:
                running_streak += 1
                if running_streak > longest_streak:
                    longest_streak = running_streak
            elif skipped_ids:
                # Excused skip freezes running_streak without inflating it.
                pass
            elif cursor_date < reference_date:
                running_streak = 0
        elif completed_ids and cursor_date < reference_date:
            # Historical completed log on a past date whose schedule was later changed.
            running_streak += 1
            if running_streak > longest_streak:
                longest_streak = running_streak

        if cursor_date == reference_date:
            current_streak = running_streak

        cursor_date += timedelta(days=1)

    if sweep_end < reference_date:
        current_streak = running_streak

    return current_streak, longest_streak


def calculate_habit_streaks(
    rule: HabitScheduleRule,
    completed_dates: set[date],
    skipped_dates: set[date],
    reference_date: date,
) -> tuple[int, int]:
    past_or_today_completed = [d for d in completed_dates if d <= reference_date]
    if not past_or_today_completed:
        return 0, 0

    earliest_date = min(rule.effective_start_date, min(past_or_today_completed))
    running_streak = 0
    longest_streak = 0
    current_streak = 0
    cursor_date = earliest_date

    while cursor_date <= reference_date:
        is_due = is_habit_due_on_date(rule, cursor_date)
        is_completed = cursor_date in completed_dates and not (
            cursor_date >= reference_date and rule.is_archived
        )
        is_skipped = cursor_date in skipped_dates and not (
            cursor_date >= reference_date and rule.is_archived
        )

        if is_due:
            if is_completed:
                running_streak += 1
                if running_streak > longest_streak:
                    longest_streak = running_streak
            elif is_skipped:
                pass
            elif cursor_date < reference_date:
                running_streak = 0
        elif is_completed and cursor_date < reference_date:
            running_streak += 1
            if running_streak > longest_streak:
                longest_streak = running_streak

        if cursor_date == reference_date:
            current_streak = running_streak

        cursor_date += timedelta(days=1)

    return current_streak, longest_streak


def calculate_weekday_productivity(
    habit_rules: list[HabitScheduleRule],
    completed_by_date: dict[date, set[int]],
    reference_today: date,
    lookback_days: int = 90,
) -> tuple[list[dict[str, object]], str | None]:
    start_date = reference_today - timedelta(days=max(1, lookback_days) - 1)
    completed_per_wd = [0] * 7
    due_per_wd = [0] * 7

    cursor_date = start_date
    while cursor_date <= reference_today:
        completed_ids = completed_by_date.get(cursor_date, set())
        done_count, due_count, _, _ = calculate_scheduled_daily_tally(
            habit_rules,
            cursor_date,
            completed_ids,
            reference_today,
        )
        wd = cursor_date.weekday()
        completed_per_wd[wd] += done_count
        due_per_wd[wd] += due_count
        cursor_date += timedelta(days=1)

    best_index: int | None = None
    best_rate = -1.0
    best_completed = -1
    entries: list[dict[str, object]] = []

    for wd in range(7):
        rate = calculate_percentage(completed_per_wd[wd], due_per_wd[wd])
        if due_per_wd[wd] > 0 and completed_per_wd[wd] > 0:
            if rate > best_rate or (rate == best_rate and completed_per_wd[wd] > best_completed):
                best_rate = rate
                best_completed = completed_per_wd[wd]
                best_index = wd
        entries.append(
            {
                "weekday": wd,
                "label": SHORT_WEEKDAY_LABELS[wd],
                "completed": completed_per_wd[wd],
                "due": due_per_wd[wd],
                "completion_rate": rate,
                "is_best": False,
            }
        )

    best_label: str | None = None
    if best_index is not None:
        entries[best_index]["is_best"] = True
        best_label = SHORT_WEEKDAY_LABELS[best_index]

    return entries, best_label


def calculate_habit_month_metrics(
    rule: HabitScheduleRule,
    year: int,
    month: int,
    completed_dates: set[date],
    skipped_dates: set[date],
    reference_today: date,
) -> tuple[int, int, int, float]:
    _, days_in_month = calendar.monthrange(year, month)
    completed_count = 0
    due_count = 0
    skipped_count = 0

    for day_number in range(1, days_in_month + 1):
        current_date = date(year, month, day_number)
        is_due = is_habit_due_on_date(rule, current_date)
        hide_archived = current_date >= reference_today and rule.is_archived
        is_done = (not hide_archived) and (current_date in completed_dates)
        is_skip = (not hide_archived) and (not is_done) and (current_date in skipped_dates)

        if is_due:
            due_count += 1
            if is_done:
                completed_count += 1
            elif is_skip:
                skipped_count += 1
        elif is_done:
            due_count += 1
            completed_count += 1
        elif is_skip:
            skipped_count += 1

    completion_rate = calculate_percentage(completed_count, due_count)
    return completed_count, due_count, skipped_count, completion_rate


def calculate_habit_heatmap_84d(
    rule: HabitScheduleRule,
    log_by_date: dict[date, tuple[bool, bool, int]],
    target_value: int,
    reference_today: date,
) -> list[dict[str, object]]:
    # Align the 12-week grid to full Mon..Sun weeks ending on the Sunday of reference_today's week.
    days_until_sunday = 6 - reference_today.weekday()
    grid_end = reference_today + timedelta(days=days_until_sunday)
    grid_start = grid_end - timedelta(days=83)

    cells: list[dict[str, object]] = []
    cursor_date = grid_start
    while cursor_date <= grid_end:
        if cursor_date > reference_today:
            status: HeatmapCellStatus = "future"
            progress_val = 0
        else:
            entry = log_by_date.get(cursor_date)
            if entry is not None:
                raw_completed, raw_skipped, raw_progress = entry
            else:
                raw_completed, raw_skipped, raw_progress = False, False, 0

            is_skipped = bool(raw_skipped)
            is_completed = (not is_skipped) and bool(raw_completed)
            progress_val = (
                0
                if is_skipped
                else (raw_progress if raw_progress > 0 else (target_value if is_completed else 0))
            )

            if is_completed:
                status = "done"
            elif is_skipped:
                status = "skipped"
            elif target_value > 1 and progress_val > 0:
                status = "partial"
            elif is_habit_due_on_date(rule, cursor_date):
                status = "missed"
            else:
                status = "rest"

        cells.append(
            {
                "date": cursor_date.isoformat(),
                "status": status,
                "progress_value": progress_val,
            }
        )
        cursor_date += timedelta(days=1)

    return cells
