from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from common.money import ZERO, fmt, quantize

from .models import FeeRule


def _monthly_volume(merchant) -> Decimal:
    from apps.payments.models import Payment

    start = timezone.now() - timezone.timedelta(days=30)
    return (
        Payment.objects.filter(merchant=merchant, created_at__gte=start, status__in=Payment.SUCCESS_LIKE).aggregate(s=Sum("amount"))["s"]
        or ZERO
    )


def _specificity(r: FeeRule) -> int:
    return (8 if r.merchant_id else 0) + (4 if r.provider_id else 0) + (2 if r.method else 0) + (1 if r.country_id else 0)


def _amount(r: FeeRule, amount: Decimal, currency: str) -> Decimal:
    fee = ZERO
    if r.kind in (FeeRule.Kind.PERCENT, FeeRule.Kind.PERCENT_PLUS_FIXED):
        fee += amount * r.rate
    if r.kind in (FeeRule.Kind.FIXED, FeeRule.Kind.PERCENT_PLUS_FIXED):
        fee += r.fixed
    if r.min_fee is not None:
        fee = max(fee, r.min_fee)
    if r.max_fee is not None:
        fee = min(fee, r.max_fee)
    return quantize(min(fee, amount), currency)


def quote(merchant, method: str, provider, amount: Decimal) -> dict:
    """Fees for one payment, fixed at creation and stored with it. Never recomputed later."""
    now = timezone.now()
    volume = None
    qs = FeeRule.objects.filter(active=True, effective_from__lte=now).filter(Q(effective_to__isnull=True) | Q(effective_to__gt=now))
    qs = qs.filter(Q(merchant=merchant) | Q(merchant__isnull=True)).filter(Q(country=merchant.country) | Q(country__isnull=True))
    qs = qs.filter(Q(currency=merchant.currency) | Q(currency="")).filter(Q(method=method) | Q(method=""))
    qs = qs.filter(Q(provider=provider) | Q(provider__isnull=True)) if provider is not None else qs.filter(provider__isnull=True)
    best: dict[str, FeeRule] = {}
    for r in qs:
        if r.min_amount is not None and amount < r.min_amount or r.max_amount is not None and amount > r.max_amount:
            continue
        if r.volume_from is not None or r.volume_to is not None:
            volume = _monthly_volume(merchant) if volume is None else volume
            if (r.volume_from is not None and volume < r.volume_from) or (r.volume_to is not None and volume >= r.volume_to):
                continue
        cur = best.get(r.party)
        if cur is None or (_specificity(r), r.effective_from) > (_specificity(cur), cur.effective_from):
            best[r.party] = r
    provider_fee = _amount(best["PROVIDER"], amount, merchant.currency) if "PROVIDER" in best else ZERO
    welipa_fee = _amount(best["WELIPA"], amount, merchant.currency) if "WELIPA" in best else ZERO
    total = min(provider_fee + welipa_fee, amount)
    return {
        "providerFee": provider_fee,
        "welipaFee": welipa_fee,
        "total": total,
        "snapshot": {
            party: {
                "ruleId": str(r.id),
                "name": r.name,
                "kind": r.kind,
                "rate": str(r.rate),
                "fixed": fmt(r.fixed),
                "placeholder": r.placeholder,
            }
            for party, r in best.items()
        },
    }
