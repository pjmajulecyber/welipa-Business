"""
Money is never a float. Decimal in Python, NUMERIC(18, 2) in PostgreSQL, decimal strings on the wire.
"""

from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import models

from .exceptions import Validation

# Minor units per currency. KES, TZS, UGX and RWF are all quoted to 2 decimals or whole units.
CURRENCY_EXPONENT = {"KES": 2, "TZS": 2, "UGX": 0, "RWF": 0, "USD": 2}
ZERO = Decimal("0")


def MoneyField(**kwargs) -> models.DecimalField:  # noqa: N802
    kwargs.setdefault("max_digits", 18)
    kwargs.setdefault("decimal_places", 2)
    return models.DecimalField(**kwargs)


def quantize(value: Decimal, currency: str) -> Decimal:
    exp = CURRENCY_EXPONENT.get(currency, 2)
    return value.quantize(Decimal(1).scaleb(-exp), rounding=ROUND_HALF_UP)


def parse_amount(raw, currency: str, *, field: str = "amount", allow_zero: bool = False) -> Decimal:
    """Parses a decimal string from a request. JSON numbers are refused: they may already be floats."""
    if not isinstance(raw, str):
        raise Validation(f"{field} must be a decimal string", {"fields": {field: ['Send amounts as strings, e.g. "1500.00".']}})
    try:
        value = Decimal(raw)
    except InvalidOperation:
        raise Validation(f"{field} is not a number", {"fields": {field: ["Not a valid amount."]}})
    if not value.is_finite() or value < 0 or (value == 0 and not allow_zero):
        raise Validation(f"{field} must be positive", {"fields": {field: ["Must be greater than zero."]}})
    exp = CURRENCY_EXPONENT.get(currency, 2)
    if value != value.quantize(Decimal(1).scaleb(-exp)):
        raise Validation(f"{field} has too many decimals for {currency}", {"fields": {field: [f"At most {exp} decimal places."]}})
    return quantize(value, currency)


def fmt(value: Decimal | None) -> str | None:
    """Decimal → wire string with 2 places ("1500.00")."""
    if value is None:
        return None
    return f"{Decimal(value):.2f}"
