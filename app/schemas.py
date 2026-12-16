from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.config import settings
from app.services.timezone_utils import is_valid_iana_timezone

PresetKey = Literal["daily_essentials", "student_focus", "wellness"]
CompletionStatus = Literal["none", "partial", "full"]
HeatmapCellStatus = Literal["done", "partial", "skipped", "missed", "rest", "future"]
RoutineGroup = Literal["morning", "afternoon", "evening", "anytime"]
ThemeKey = Literal[
    "ios_dark",
    "clean_paper",
    "midnight_ocean",
    "matcha_forest",
    "espresso_warm",
    "nordic_sand",
]

DEFAULT_SCHEDULE_DAYS: list[int] = [0, 1, 2, 3, 4, 5, 6]
MONTHLY_SKIP_DATE_LIMIT: int = 2
ROUTINE_GROUP_ORDER: dict[str, int] = {
    "morning": 0,
    "afternoon": 1,
    "evening": 2,
    "anytime": 3,
}


def _normalize_optional_text(raw_value: Optional[str]) -> Optional[str]:
    if raw_value is None:
        return None
    cleaned = raw_value.strip()
    return cleaned if cleaned else None


def parse_schedule_days_string(raw_schedule: str | list[int]) -> list[int]:
    if isinstance(raw_schedule, list):
        return _validate_schedule_days_list(raw_schedule)
    cleaned = (raw_schedule or "").strip()
    if not cleaned:
        return list(DEFAULT_SCHEDULE_DAYS)
    parsed_days: list[int] = []
    for token in cleaned.split(","):
        stripped = token.strip()
        if not stripped:
            continue
        day_num = int(stripped)
        if 0 <= day_num <= 6:
            parsed_days.append(day_num)
    unique_sorted = sorted(set(parsed_days))
    return unique_sorted if unique_sorted else list(DEFAULT_SCHEDULE_DAYS)


def serialize_schedule_days_list(days: list[int]) -> str:
    validated = _validate_schedule_days_list(days)
    return ",".join(str(day_num) for day_num in validated)


def _validate_schedule_days_list(raw_days: list[int]) -> list[int]:
    if not isinstance(raw_days, list) or len(raw_days) == 0:
        raise ValueError("schedule_days must be a non-empty list of weekday integers (0=Mon..6=Sun).")

    cleaned_days: set[int] = set()
    for item in raw_days:
        if isinstance(item, bool) or not isinstance(item, int) or item < 0 or item > 6:
            raise ValueError("Each weekday in schedule_days must be an integer between 0 (Mon) and 6 (Sun).")
        cleaned_days.add(item)

    if not cleaned_days:
        raise ValueError("Select at least one scheduled weekday.")
    return sorted(cleaned_days)


class UserProfileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    name: str
    auth_provider: str
    theme: str
    timezone: str
    day_cutoff_hour: int = 0
    is_admin: bool = False
    is_demo: bool = False

    @model_validator(mode="after")
    def sync_demo_account_flags(self) -> "UserProfileRead":
        is_demo_account = self.email.strip().lower() == settings.guest_user_email.lower()
        self.is_demo = is_demo_account
        if is_demo_account:
            self.is_admin = False
        return self


class SeedHabitInput(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    category: Optional[str] = Field(default=None, max_length=80)
    routine_group: RoutineGroup = "anytime"
    sort_order: Optional[int] = Field(default=None, ge=0, le=100000)
    target_value: int = Field(default=1, ge=1, le=999)
    target_unit: Optional[str] = Field(default=None, max_length=32)
    schedule_days: list[int] = Field(default_factory=lambda: list(DEFAULT_SCHEDULE_DAYS))

    @field_validator("name")
    @classmethod
    def validate_name(cls, raw_name: str) -> str:
        cleaned = raw_name.strip()
        if not cleaned:
            raise ValueError("Habit name cannot be blank.")
        return cleaned

    @field_validator("category", "target_unit")
    @classmethod
    def validate_optional_text_fields(cls, raw_text: Optional[str]) -> Optional[str]:
        return _normalize_optional_text(raw_text)

    @field_validator("schedule_days")
    @classmethod
    def validate_schedule_days(cls, raw_days: list[int]) -> list[int]:
        return _validate_schedule_days_list(raw_days)


class AuthRegisterRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=72)
    seed_habits: Optional[list[SeedHabitInput]] = Field(default=None, max_length=30)

    @field_validator("name")
    @classmethod
    def validate_name(cls, raw_name: str) -> str:
        cleaned = raw_name.strip()
        if not cleaned:
            raise ValueError("Name cannot be blank.")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_email(cls, raw_email: EmailStr) -> str:
        return str(raw_email).strip().lower()

    @field_validator("password")
    @classmethod
    def validate_password_bytes(cls, raw_password: str) -> str:
        if len(raw_password.encode("utf-8")) > 72:
            raise ValueError("Password cannot exceed 72 UTF-8 bytes.")
        return raw_password


class AuthLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, raw_email: EmailStr) -> str:
        return str(raw_email).strip().lower()


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserProfileRead


class UserPreferencesUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=120)
    theme: Optional[ThemeKey] = Field(default=None)
    timezone: Optional[str] = Field(default=None, max_length=64)
    day_cutoff_hour: Optional[int] = Field(default=None, ge=0, le=4)

    @field_validator("day_cutoff_hour", mode="before")
    @classmethod
    def reject_boolean_cutoff(cls, raw_cutoff: object) -> object:
        if isinstance(raw_cutoff, bool):
            raise ValueError("day_cutoff_hour must be an integer between 0 and 4.")
        return raw_cutoff

    @field_validator("name")
    @classmethod
    def validate_name(cls, raw_name: Optional[str]) -> Optional[str]:
        if raw_name is None:
            return None
        cleaned = raw_name.strip()
        if not cleaned:
            raise ValueError("Name cannot be blank.")
        return cleaned

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, raw_timezone: Optional[str]) -> Optional[str]:
        if raw_timezone is None:
            return None
        cleaned = raw_timezone.strip()
        if not is_valid_iana_timezone(cleaned):
            raise ValueError(f"Invalid IANA timezone '{raw_timezone}'.")
        return cleaned


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=72)

    @field_validator("new_password")
    @classmethod
    def validate_new_password_bytes(cls, raw_password: str) -> str:
        if len(raw_password.encode("utf-8")) > 72:
            raise ValueError("Password cannot exceed 72 UTF-8 bytes.")
        return raw_password


class DeleteAccountRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=128)


class BackupUserSettings(BaseModel):
    theme: Optional[ThemeKey] = None
    timezone: Optional[str] = Field(default=None, max_length=64)
    day_cutoff_hour: Optional[int] = Field(default=None, ge=0, le=4)


class BackupHabitItem(BaseModel):
    id: Optional[int] = None
    name: str = Field(..., min_length=1, max_length=160)
    category: Optional[str] = Field(default=None, max_length=80)
    routine_group: RoutineGroup = "anytime"
    sort_order: int = Field(default=0, ge=0, le=100000)
    target_value: int = Field(default=1, ge=1, le=999)
    target_unit: Optional[str] = Field(default=None, max_length=32)
    schedule_days: list[int] = Field(default_factory=lambda: list(DEFAULT_SCHEDULE_DAYS))
    is_active: bool = True
    is_archived: bool = False
    archived_at: Optional[date] = None

    @field_validator("name")
    @classmethod
    def validate_backup_habit_name(cls, raw_name: str) -> str:
        cleaned = raw_name.strip()
        if not cleaned:
            raise ValueError("Habit name cannot be blank.")
        return cleaned

    @field_validator("schedule_days", mode="before")
    @classmethod
    def validate_backup_schedule_days(cls, raw_days: str | list[int]) -> list[int]:
        return parse_schedule_days_string(raw_days)


class BackupLogItem(BaseModel):
    habit_id: Optional[int] = None
    habit_name: Optional[str] = Field(default=None, max_length=160)
    habit_routine_group: Optional[RoutineGroup] = None
    log_date: date
    completed: bool = False
    progress_value: int = Field(default=0, ge=0, le=99999)
    is_skipped: bool = False
    doc_link: Optional[str] = Field(default=None, max_length=500)
    note: Optional[str] = Field(default=None, max_length=2000)


class BackupCheckinItem(BaseModel):
    checkin_date: date
    mood: Optional[int] = Field(default=None, ge=1, le=5)
    energy: Optional[int] = Field(default=None, ge=1, le=5)


class JsonBackupPayload(BaseModel):
    version: int = Field(default=1, ge=1, le=10)
    exported_at: Optional[str] = None
    user_settings: Optional[BackupUserSettings] = None
    habits: list[BackupHabitItem] = Field(default_factory=list, max_length=500)
    logs: list[BackupLogItem] = Field(default_factory=list, max_length=50000)
    daily_checkins: list[BackupCheckinItem] = Field(default_factory=list, max_length=5000)


class JsonImportResponse(BaseModel):
    habits_created: int
    habits_matched: int
    logs_upserted: int
    checkins_upserted: int
    detail: str


class HabitCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    category: Optional[str] = Field(default=None, max_length=80)
    routine_group: RoutineGroup = "anytime"
    sort_order: Optional[int] = Field(default=None, ge=0, le=100000)
    target_value: int = Field(default=1, ge=1, le=999)
    target_unit: Optional[str] = Field(default=None, max_length=32)
    schedule_days: list[int] = Field(default_factory=lambda: list(DEFAULT_SCHEDULE_DAYS))

    @field_validator("name")
    @classmethod
    def validate_name(cls, raw_name: str) -> str:
        cleaned = raw_name.strip()
        if not cleaned:
            raise ValueError("Habit name cannot be blank.")
        return cleaned

    @field_validator("category", "target_unit")
    @classmethod
    def validate_optional_text_fields(cls, raw_text: Optional[str]) -> Optional[str]:
        return _normalize_optional_text(raw_text)

    @field_validator("schedule_days")
    @classmethod
    def validate_schedule_days(cls, raw_days: list[int]) -> list[int]:
        return _validate_schedule_days_list(raw_days)


class HabitUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=160)
    category: Optional[str] = Field(default=None, max_length=80)
    routine_group: Optional[RoutineGroup] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=100000)
    target_value: Optional[int] = Field(default=None, ge=1, le=999)
    target_unit: Optional[str] = Field(default=None, max_length=32)
    schedule_days: Optional[list[int]] = None
    is_active: Optional[bool] = None
    is_archived: Optional[bool] = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, raw_name: Optional[str]) -> Optional[str]:
        if raw_name is None:
            return None
        cleaned = raw_name.strip()
        if not cleaned:
            raise ValueError("Habit name cannot be blank.")
        return cleaned

    @field_validator("category", "target_unit")
    @classmethod
    def validate_optional_text_fields(cls, raw_text: Optional[str]) -> Optional[str]:
        return _normalize_optional_text(raw_text)

    @field_validator("schedule_days")
    @classmethod
    def validate_schedule_days(cls, raw_days: Optional[list[int]]) -> Optional[list[int]]:
        if raw_days is None:
            return None
        return _validate_schedule_days_list(raw_days)


class HabitReorderItem(BaseModel):
    id: int
    sort_order: int = Field(..., ge=0, le=100000)


class HabitReorderRequest(BaseModel):
    items: list[HabitReorderItem] = Field(..., min_length=1)


class HabitRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    name: str
    category: Optional[str]
    routine_group: RoutineGroup = "anytime"
    sort_order: int = 0
    target_value: int = 1
    target_unit: Optional[str] = None
    schedule_days: list[int]
    is_active: bool
    is_archived: bool
    archived_at: Optional[date]
    created_at: datetime

    @field_validator("routine_group", mode="before")
    @classmethod
    def normalize_orm_routine_group(cls, raw_group: Optional[str]) -> str:
        cleaned = (raw_group or "anytime").strip().lower()
        return cleaned if cleaned in ROUTINE_GROUP_ORDER else "anytime"

    @field_validator("schedule_days", mode="before")
    @classmethod
    def parse_orm_schedule_days(cls, raw_value: str | list[int]) -> list[int]:
        return parse_schedule_days_string(raw_value)


class PresetRequest(BaseModel):
    preset: PresetKey


class PresetResponse(BaseModel):
    preset: PresetKey
    added_count: int
    habits: list[HabitRead]


class LogUpsertRequest(BaseModel):
    habit_id: int
    log_date: date
    completed: Optional[bool] = None
    progress_value: Optional[int] = Field(default=None, ge=0, le=99999)
    is_skipped: Optional[bool] = None
    doc_link: Optional[str] = Field(default=None, max_length=500)
    note: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("progress_value", mode="before")
    @classmethod
    def reject_boolean_progress(cls, raw_progress: object) -> object:
        if isinstance(raw_progress, bool):
            raise ValueError("progress_value must be an integer, not a boolean.")
        return raw_progress

    @field_validator("doc_link", "note")
    @classmethod
    def normalize_optional_fields(cls, raw_value: Optional[str]) -> Optional[str]:
        return _normalize_optional_text(raw_value)


class HabitLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    habit_id: int
    log_date: date
    completed: bool
    progress_value: int = 0
    is_skipped: bool = False
    doc_link: Optional[str]
    note: Optional[str]


class LogUpsertResponse(BaseModel):
    log: HabitLogRead
    daily_progress_percent: float
    completed_count: int
    total_count: int
    skips_used_month: int = 0
    skips_limit_month: int = MONTHLY_SKIP_DATE_LIMIT


class DailyCheckinUpsertRequest(BaseModel):
    mood: Optional[int] = Field(default=None, ge=1, le=5)
    energy: Optional[int] = Field(default=None, ge=1, le=5)

    @field_validator("mood", "energy", mode="before")
    @classmethod
    def reject_boolean_rating(cls, raw_rating: object) -> object:
        if isinstance(raw_rating, bool):
            raise ValueError("Rating must be an integer between 1 and 5, or null.")
        return raw_rating


class DailyCheckinRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    checkin_date: date
    mood: Optional[int] = None
    energy: Optional[int] = None
    updated_at: Optional[datetime] = None


class MonthProgressSummary(BaseModel):
    month: int
    progress_percent: float
    completed_count: int
    total_count: int


class YearCalendarResponse(BaseModel):
    year: int
    yearly_progress_percent: float
    active_habits_count: int
    month_percentages: dict[int, float]
    months: list[MonthProgressSummary]
    day_statuses: dict[str, CompletionStatus]


class DayProgressSummary(BaseModel):
    date: str
    completed: int
    total: int
    percent: float
    status: CompletionStatus


class MonthCalendarResponse(BaseModel):
    year: int
    month: int
    monthly_progress_percent: float
    current_streak: int
    longest_streak: int
    active_habits_count: int
    skips_used_month: int = 0
    skips_limit_month: int = MONTHLY_SKIP_DATE_LIMIT
    days: dict[str, DayProgressSummary]


class WeeklyHabitProgress(BaseModel):
    habit_id: int
    name: str
    category: Optional[str]
    routine_group: RoutineGroup = "anytime"
    sort_order: int = 0
    target_value: int = 1
    target_unit: Optional[str] = None
    schedule_days: list[int]
    scheduled_mask: list[bool]
    days: list[bool]
    day_progress_values: list[int] = Field(default_factory=list)
    day_skipped_flags: list[bool] = Field(default_factory=list)
    completed_days: int
    total_days: int
    ratio: str
    percent: float


class WeekCalendarResponse(BaseModel):
    reference_date: str
    today_date: str
    start_date: str
    end_date: str
    week_dates: list[str]
    weekly_progress_percent: float
    skips_used_month: int = 0
    skips_limit_month: int = MONTHLY_SKIP_DATE_LIMIT
    daily_summaries: list[DayProgressSummary] = Field(default_factory=list)
    habits: list[WeeklyHabitProgress]


class AdminUserRead(BaseModel):
    id: int
    name: str
    email: str
    auth_provider: str
    is_admin: bool
    created_at: datetime
    habit_count: int
    log_count: int


class AdminDeleteUserResponse(BaseModel):
    deleted_user_id: int
    detail: str


class AdminResetGuestResponse(BaseModel):
    email: str
    habit_count: int
    log_count: int
    detail: str


class DemoSnapshotResponse(BaseModel):
    user: UserProfileRead
    today_date: str
    habits: list[HabitRead]
    logs: list[HabitLogRead]
    checkins: list[DailyCheckinRead] = Field(default_factory=list)


class DailyHabitChecklistItem(BaseModel):
    habit_id: int
    name: str
    category: Optional[str]
    routine_group: RoutineGroup = "anytime"
    sort_order: int = 0
    target_value: int = 1
    target_unit: Optional[str] = None
    schedule_days: list[int]
    is_scheduled: bool
    is_active: bool
    is_archived: bool
    completed: bool
    progress_value: int = 0
    is_skipped: bool = False
    doc_link: Optional[str]
    note: Optional[str]


class DayCalendarResponse(BaseModel):
    date: str
    today_date: str
    is_today: bool
    is_locked: bool
    daily_progress_percent: float
    completed_count: int
    total_count: int
    skips_used_month: int = 0
    skips_limit_month: int = MONTHLY_SKIP_DATE_LIMIT
    checkin: Optional[DailyCheckinRead] = None
    habits: list[DailyHabitChecklistItem]


class WeekdayProductivityItem(BaseModel):
    weekday: int
    label: str
    completed: int
    due: int
    completion_rate: float
    is_best: bool = False


class HabitHeatmapCell(BaseModel):
    date: str
    status: HeatmapCellStatus
    progress_value: int = 0


class HabitInsightBreakdownItem(BaseModel):
    habit_id: int
    name: str
    category: Optional[str] = None
    routine_group: RoutineGroup = "anytime"
    target_value: int = 1
    target_unit: Optional[str] = None
    is_archived: bool = False
    completed: int
    due: int
    skipped: int
    completion_rate: float
    current_streak: int
    longest_streak: int
    heatmap: list[HabitHeatmapCell] = Field(default_factory=list)


class InsightsSummary(BaseModel):
    current_streak: int
    longest_streak: int
    month_completion_rate: float
    total_completed_all_time: int
    total_completed_month: int
    month_avg_mood: Optional[float] = None
    month_avg_energy: Optional[float] = None
    best_weekday: Optional[str] = None


class InsightsResponse(BaseModel):
    year: int
    month: int
    today_date: str
    summary: InsightsSummary
    weekday_productivity: list[WeekdayProductivityItem]
    habits: list[HabitInsightBreakdownItem]
