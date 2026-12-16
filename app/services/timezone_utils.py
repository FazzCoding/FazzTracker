from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

DEFAULT_TIMEZONE_NAME = "Asia/Jakarta"


def resolve_zoneinfo(timezone_name: str | None) -> ZoneInfo:
    candidate = (timezone_name or "").strip() or DEFAULT_TIMEZONE_NAME
    try:
        return ZoneInfo(candidate)
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        return ZoneInfo(DEFAULT_TIMEZONE_NAME)


def is_valid_iana_timezone(timezone_name: str) -> bool:
    cleaned = timezone_name.strip()
    if not cleaned or cleaned.startswith("/") or ".." in cleaned:
        return False
    try:
        ZoneInfo(cleaned)
        return True
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        return False


def get_user_today(
    timezone_name: str | None,
    day_cutoff_hour: int = 0,
    now_utc: datetime | None = None,
) -> date:
    user_tz = resolve_zoneinfo(timezone_name)
    current_local = (
        now_utc.astimezone(user_tz) if now_utc is not None else datetime.now(user_tz)
    )
    clamped_cutoff = max(0, min(4, int(day_cutoff_hour or 0)))
    if clamped_cutoff > 0 and current_local.hour < clamped_cutoff:
        return (current_local - timedelta(days=1)).date()
    return current_local.date()


def datetime_to_user_date(timestamp: datetime, timezone_name: str | None) -> date:
    user_tz = resolve_zoneinfo(timezone_name)
    aware_timestamp = (
        timestamp.replace(tzinfo=timezone.utc)
        if timestamp.tzinfo is None
        else timestamp
    )
    return aware_timestamp.astimezone(user_tz).date()
