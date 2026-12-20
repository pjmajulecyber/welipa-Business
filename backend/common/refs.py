import secrets
from datetime import datetime
from zoneinfo import ZoneInfo

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I


def code(n: int) -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(n))


def reference(prefix: str, tz: str = "Africa/Nairobi", at: datetime | None = None) -> str:
    """Human reference, e.g. WLP-261220-7KQ4M2 (date in the merchant's time zone)."""
    d = (at or datetime.now(ZoneInfo("UTC"))).astimezone(ZoneInfo(tz))
    return f"{prefix}-{d:%y%m%d}-{code(6)}"
