from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db.models import Sum
from django.utils import timezone

from common.exceptions import ApiError
from common.money import fmt
from common.timeutil import day_bounds, today

from .models import FraudAlert, RiskProfile, SanctionsScreening


def limits_for(merchant) -> dict:
    c = merchant.country
    rp = RiskProfile.objects.filter(merchant=merchant).first()
    max_amount = c.max_amount
    if rp and rp.per_payment_max is not None:
        max_amount = min(max_amount, rp.per_payment_max)
    return {"minAmount": fmt(c.min_amount), "maxAmount": fmt(max_amount), "dailyLimit": fmt(rp.daily_limit if rp else c.daily_limit)}


def check_payment(merchant, amount: Decimal, *, customer_phone: str | None = None):
    """Pre-authorisation checks: per-payment limits, daily limit, velocity. Raises LIMIT_EXCEEDED."""
    from apps.payments.models import Payment

    lim = limits_for(merchant)
    if amount < Decimal(lim["minAmount"]) or amount > Decimal(lim["maxAmount"]):
        raise ApiError(
            "LIMIT_EXCEEDED",
            "This amount is outside the allowed range.",
            status=422,
            details={"minAmount": lim["minAmount"], "maxAmount": lim["maxAmount"]},
        )
    start, end = day_bounds(today(merchant.time_zone), merchant.time_zone)
    taken = Payment.objects.filter(merchant=merchant, created_at__gte=start, created_at__lt=end, status__in=Payment.SUCCESS_LIKE).aggregate(
        s=Sum("amount")
    )["s"] or Decimal(0)
    if taken + amount > Decimal(lim["dailyLimit"]):
        alert(merchant, None, "DAILY_LIMIT", "HIGH", f"Daily limit {lim['dailyLimit']} would be exceeded")
        raise ApiError(
            "LIMIT_EXCEEDED",
            "Your daily collection limit has been reached. Contact Welipa to raise it.",
            status=422,
            details={"dailyLimit": lim["dailyLimit"]},
        )
    if customer_phone:
        recent = Payment.objects.filter(
            merchant=merchant, customer_phone_hash=phone_hash(customer_phone), created_at__gte=timezone.now() - timedelta(minutes=10)
        ).count()
        if recent >= getattr(settings, "RISK_MAX_REQUESTS_PER_PHONE_10MIN", 5):
            alert(merchant, None, "VELOCITY_PHONE", "MEDIUM", "Many payment requests to one phone in 10 minutes")
            raise ApiError("LIMIT_EXCEEDED", "Too many requests to this phone number. Wait a few minutes.", status=422)


def phone_hash(phone: str) -> str:
    from common.crypto import hash_secret

    return hash_secret("phone:" + phone)


def alert(merchant, payment, rule, severity, detail):
    return FraudAlert.objects.create(merchant=merchant, payment=payment, rule=rule, severity=severity, detail=detail[:300])


def screening_blockers(merchant) -> list[str]:
    """Sanctions screening must be CLEAR for the business and its owner before approval when required."""
    if not getattr(settings, "REQUIRE_SANCTIONS_SCREENING", False):
        return []
    out = []
    for subject in ("MERCHANT", "OWNER"):
        last = SanctionsScreening.objects.filter(merchant=merchant, subject_type=subject).order_by("-screened_at").first()
        if last is None:
            out.append(f"SCREENING_MISSING:{subject}")
        elif last.result != SanctionsScreening.Result.CLEAR:
            out.append(f"SCREENING_NOT_CLEAR:{subject}")
    return out
