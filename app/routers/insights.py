import calendar
from collections import defaultdict
from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_current_user, get_db
from app.models import DailyCheckin, HabitLog, User
from app.routers.calendar import _fetch_all_user_habits_and_rules, _validate_year_month
from app.schemas import (
    HabitHeatmapCell,
    HabitInsightBreakdownItem,
    InsightsResponse,
    InsightsSummary,
    ROUTINE_GROUP_ORDER,
    WeekdayProductivityItem,
)
from app.services.analytics import (
    calculate_habit_heatmap_84d,
    calculate_habit_month_metrics,
    calculate_habit_streaks,
    calculate_monthly_summary,
    calculate_streaks,
    calculate_weekday_productivity,
)
from app.services.timezone_utils import get_user_today

router = APIRouter(prefix="/api", tags=["insights"])


@router.get("/insights", response_model=InsightsResponse)
def get_user_insights(
    year: int | None = Query(default=None),
    month: int | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InsightsResponse:
    user_today = get_user_today(current_user.timezone, current_user.day_cutoff_hour)
    target_year = year if year is not None else user_today.year
    target_month = month if month is not None else user_today.month
    _validate_year_month(target_year, target_month)

    all_habits, habit_rules, rule_by_id = _fetch_all_user_habits_and_rules(db, current_user)

    all_logs = (
        db.query(HabitLog)
        .filter(HabitLog.user_id == current_user.id)
        .all()
    )

    all_completed_by_date: dict[date, set[int]] = defaultdict(set)
    all_skipped_by_date: dict[date, set[int]] = defaultdict(set)
    completed_dates_by_habit: dict[int, set[date]] = defaultdict(set)
    skipped_dates_by_habit: dict[int, set[date]] = defaultdict(set)
    log_by_habit_date: dict[int, dict[date, tuple[bool, bool, int]]] = defaultdict(dict)
    total_completed_all_time = 0

    for log_entry in all_logs:
        is_skipped = bool(log_entry.is_skipped)
        is_completed = (not is_skipped) and bool(log_entry.completed)
        progress_val = 0 if is_skipped else int(log_entry.progress_value or 0)

        log_by_habit_date[log_entry.habit_id][log_entry.log_date] = (
            is_completed,
            is_skipped,
            progress_val,
        )
        if is_completed:
            all_completed_by_date[log_entry.log_date].add(log_entry.habit_id)
            completed_dates_by_habit[log_entry.habit_id].add(log_entry.log_date)
            total_completed_all_time += 1
        elif is_skipped:
            all_skipped_by_date[log_entry.log_date].add(log_entry.habit_id)
            skipped_dates_by_habit[log_entry.habit_id].add(log_entry.log_date)

    _, last_day_of_month = calendar.monthrange(target_year, target_month)
    month_start = date(target_year, target_month, 1)
    month_end = date(target_year, target_month, last_day_of_month)

    month_completed_by_date = {
        log_day: habit_ids
        for log_day, habit_ids in all_completed_by_date.items()
        if month_start <= log_day <= month_end
    }

    month_completion_rate, total_completed_month, _, _ = calculate_monthly_summary(
        target_year,
        target_month,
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

    weekday_raw, best_weekday = calculate_weekday_productivity(
        habit_rules,
        all_completed_by_date,
        user_today,
        lookback_days=90,
    )

    month_checkins = (
        db.query(DailyCheckin)
        .filter(
            DailyCheckin.user_id == current_user.id,
            DailyCheckin.checkin_date >= month_start,
            DailyCheckin.checkin_date <= month_end,
        )
        .all()
    )
    mood_scores = [int(c.mood) for c in month_checkins if c.mood is not None]
    energy_scores = [int(c.energy) for c in month_checkins if c.energy is not None]
    month_avg_mood = round(sum(mood_scores) / len(mood_scores), 1) if mood_scores else None
    month_avg_energy = round(sum(energy_scores) / len(energy_scores), 1) if energy_scores else None

    habit_breakdowns: list[HabitInsightBreakdownItem] = []
    for habit in all_habits:
        rule = rule_by_id[habit.id]
        habit_completed_dates = completed_dates_by_habit.get(habit.id, set())
        habit_skipped_dates = skipped_dates_by_habit.get(habit.id, set())

        completed_m, due_m, skipped_m, rate_m = calculate_habit_month_metrics(
            rule,
            target_year,
            target_month,
            habit_completed_dates,
            habit_skipped_dates,
            user_today,
        )

        if rule.is_archived and due_m == 0 and completed_m == 0 and skipped_m == 0:
            continue

        habit_cur_streak, habit_best_streak = calculate_habit_streaks(
            rule,
            habit_completed_dates,
            habit_skipped_dates,
            user_today,
        )
        target_val = max(1, habit.target_value or 1)
        heatmap_raw = calculate_habit_heatmap_84d(
            rule,
            log_by_habit_date.get(habit.id, {}),
            target_val,
            user_today,
        )
        normalized_group = (
            habit.routine_group
            if habit.routine_group in ROUTINE_GROUP_ORDER
            else "anytime"
        )

        habit_breakdowns.append(
            HabitInsightBreakdownItem(
                habit_id=habit.id,
                name=habit.name,
                category=habit.category,
                routine_group=normalized_group,  # type: ignore[arg-type]
                target_value=target_val,
                target_unit=habit.target_unit,
                is_archived=rule.is_archived,
                completed=completed_m,
                due=due_m,
                skipped=skipped_m,
                completion_rate=rate_m,
                current_streak=habit_cur_streak,
                longest_streak=habit_best_streak,
                heatmap=[HabitHeatmapCell(**cell) for cell in heatmap_raw],  # type: ignore[arg-type]
            )
        )

    return InsightsResponse(
        year=target_year,
        month=target_month,
        today_date=user_today.isoformat(),
        summary=InsightsSummary(
            current_streak=current_streak,
            longest_streak=longest_streak,
            month_completion_rate=month_completion_rate,
            total_completed_all_time=total_completed_all_time,
            total_completed_month=total_completed_month,
            month_avg_mood=month_avg_mood,
            month_avg_energy=month_avg_energy,
            best_weekday=best_weekday,
        ),
        weekday_productivity=[
            WeekdayProductivityItem(**item) for item in weekday_raw  # type: ignore[arg-type]
        ],
        habits=habit_breakdowns,
    )
