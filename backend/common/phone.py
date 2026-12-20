import re

E164 = re.compile(r"^\+\d{10,15}$")
# Mobile ranges accepted for mobile money collection, per market.
MOBILE_PATTERNS = {
    "KE": re.compile(r"^\+254(7\d{8}|1\d{8})$"),
    "TZ": re.compile(r"^\+255[67]\d{8}$"),
    "UG": re.compile(r"^\+256[7]\d{8}$"),
    "RW": re.compile(r"^\+250[7]\d{8}$"),
}


def is_e164(phone: str) -> bool:
    return bool(E164.match(phone or ""))


def is_mobile(phone: str, country: str) -> bool:
    p = MOBILE_PATTERNS.get(country)
    return bool(p and p.match(phone or ""))


def mask(phone: str | None) -> str | None:
    """+254712345678 → +254 7•• ••• 678 (enough to recognise, not to reuse)."""
    if not phone:
        return None
    return f"{phone[:4]} {phone[4]}•• ••• {phone[-3:]}"


def msisdn(phone: str) -> str:
    """E.164 without the plus, as Daraja expects (2547XXXXXXXX)."""
    return phone.lstrip("+")
