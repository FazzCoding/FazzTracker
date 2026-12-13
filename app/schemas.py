from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.services.timezone_utils import is_valid_iana_timezone

PresetKey = Literal["daily_essentials", "student_focus", "wellness"]
CompletionStatus = Literal["none", "partial", "full"]
ThemeKey = Literal[
    "ios_dark",
    "clean_paper",
    "midnight_ocean",
    "matcha_forest",
    "espresso_warm",
    "nordic_sand",
]

DEFAULT_SCHEDULE_DAYS: list[int] = [0, 1, 2, 3, 4, 5, 6]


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


class AuthRegisterRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=72)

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


class HabitCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    category: Optional[str] = Field(default=None, max_length=80)
    schedule_days: list[int] = Field(default_factory=lambda: list(DEFAULT_SCHEDULE_DAYS))

    @field_validator("name")
    @classmethod
    def validate_name(cls, raw_name: str) -> str:
        cleaned = raw_name.strip()
        if not cleaned:
            raise ValueError("Habit name cannot be blank.")
        return cleaned

    @field_validator("category")
    @classmethod
    def validate_category(cls, raw_category: Optional[str]) -> Optional[str]:
        return _normalize_optional_text(raw_category)

    @field_validator("schedule_days")
    @classmethod
    def validate_schedule_days(cls, raw_days: list[int]) -> list[int]:
        return _validate_schedule_days_list(raw_days)


class HabitUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=160)
    category: Optional[str] = Field(default=None, max_length=80)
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

    @field_validator("category")
    @classmethod
    def validate_category(cls, raw_category: Optional[str]) -> Optional[str]:
        return _normalize_optional_text(raw_category)

    @field_validator("schedule_days")
    @classmethod
    def validate_schedule_days(cls, raw_days: Optional[list[int]]) -> Optional[list[int]]:
        if raw_days is None:
            return None
        return _validate_schedule_days_list(raw_days)


class HabitRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    name: str
    category: Optional[str]
    schedule_days: list[int]
    is_active: bool
    is_archived: bool
    archived_at: Optional[date]
    created_at: datetime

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
    completed: bool
    doc_link: Optional[str] = Field(default=None, max_length=500)
    note: Optional[str] = Field(default=None, max_length=2000)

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
    doc_link: Optional[str]
    note: Optional[str]


class LogUpsertResponse(BaseModel):
    log: HabitLogRead
    daily_progress_percent: float
    completed_count: int
    total_count: int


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
    days: dict[str, DayProgressSummary]


class WeeklyHabitProgress(BaseModel):
    habit_id: int
    name: str
    category: Optional[str]
    schedule_days: list[int]
    scheduled_mask: list[bool]
    days: list[bool]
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
    habits: list[WeeklyHabitProgress]


class DailyHabitChecklistItem(BaseModel):
    habit_id: int
    name: str
    category: Optional[str]
    schedule_days: list[int]
    is_scheduled: bool
    is_active: bool
    is_archived: bool
    completed: bool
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
    habits: list[DailyHabitChecklistItem]
