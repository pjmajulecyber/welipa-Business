from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.utils import timezone


def iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.astimezone(ZoneInfo("UTC")).isoformat().replace("+00:00", "Z")


def local_day(dt: datetime, tz: str) -> date:
    return dt.astimezone(ZoneInfo(tz)).date()


def day_bounds(d: date, tz: str) -> tuple[datetime, datetime]:
    """[start, end) of a business day in the merchant's time zone, as aware UTC datetimes."""
    z = ZoneInfo(tz)
    start = datetime.combine(d, time.min, tzinfo=z)
    return start, start + timedelta(days=1)


def today(tz: str) -> date:
    return timezone.now().astimezone(ZoneInfo(tz)).date()
