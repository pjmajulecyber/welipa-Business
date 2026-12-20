from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone

from apps.audit import services as audit
from common import refs
from common.exceptions import Conflict, Validation
from common.money import ZERO, fmt
from common.timeutil import iso

from .models import Settlement, SettlementAccount


def present_account(a: SettlementAccount) -> dict:
    return {
        "id": str(a.id),
        "kind": a.kind,
        "institution": a.institution,
        "accountName": a.account_name,
        "accountMasked": a.account_masked,
        "primary": a.primary,
        "status": a.status,
        "schedule": a.schedule,
        "createdAt": iso(a.created_at),
    }


def present(s: Settlement) -> dict:
    return {
        "id": str(s.id),
        "reference": s.reference,
        "periodStart": iso(s.period_start),
        "periodEnd": iso(s.period_end),
        "currency": s.currency,
        "gross": fmt(s.gross),
        "fees": fmt(s.fees),
        "refunds": fmt(s.refunds),
        "reversals": fmt(s.reversals),
        "net": fmt(s.net),
        "status": s.status,
        "expectedAt": iso(s.expected_at),
        "settledAt": iso(s.settled_at),
        "destination": {"institution": s.destination_institution, "accountMasked": s.destination_masked},
        "providerReference": s.provider_reference,
        "paymentCount": s.payment_count,
        "note": s.note,
        "byMethod": s.by_method,
        "providerId": s.provider_id,
        "sandbox": s.sandbox,
    }


def mask_account(number: str) -> str:
    digits = "".join(ch for ch in number if ch.isdigit())
    return f"•••• {digits[-4:]}"


@transaction.atomic
def build_batches(merchant, *, upto=None) -> list[Settlement]:
    """
    Group verified, unsettled payments from completed business days into one expected payout
    per provider. This records what the provider should pay; it is NOT money received.
    """
    from apps.payments.models import Payment, Refund

    tz = ZoneInfo(merchant.time_zone)
    today_start = datetime.combine(timezone.now().astimezone(tz).date(), time.min, tzinfo=tz)
    cutoff = upto or today_start
    qs = Payment.objects.select_for_update(of=("self",)).filter(
        merchant=merchant,
        status=Payment.Status.SUCCESSFUL,
        verified=True,
        settlement_status=Payment.Settlement.UNSETTLED,
        completed_at__lt=cutoff,
    )
    groups = defaultdict(list)
    for p in qs.select_related("provider"):
        groups[(p.provider_id, p.sandbox)].append(p)
    dest = SettlementAccount.objects.filter(merchant=merchant, primary=True, status=SettlementAccount.Status.VERIFIED).first()
    out = []
    for (provider_id, sandbox), payments in groups.items():
        gross = sum((p.amount for p in payments), ZERO)
        fees = sum((p.fee for p in payments), ZERO)
        refunds = sum((p.refunded_amount for p in payments), ZERO)
        # Refunds completed on payments that were already settled come off this payout.
        late = list(
            Refund.objects.select_for_update(of=("self",)).filter(
                payment__merchant=merchant,
                payment__provider_id=provider_id,
                payment__sandbox=sandbox,
                status=Refund.Status.COMPLETED,
                settlement__isnull=True,
                payment__settlement_status=Payment.Settlement.SETTLED,
            )
        )
        refunds += sum((r.amount for r in late), ZERO)
        by_method = defaultdict(lambda: [ZERO, 0])
        for p in payments:
            by_method[p.method][0] += p.amount
            by_method[p.method][1] += 1
        s = Settlement.objects.create(
            reference=refs.reference("DEMO-STL" if sandbox else "STL", merchant.time_zone),
            merchant=merchant,
            provider_id=provider_id,
            currency=merchant.currency,
            period_start=min(p.completed_at for p in payments),
            period_end=cutoff,
            gross=gross,
            fees=fees,
            refunds=refunds,
            reversals=ZERO,
            net=gross - fees - refunds,
            status=Settlement.Status.PENDING if dest else Settlement.Status.ON_HOLD,
            expected_at=cutoff + timedelta(days=1, hours=10),
            destination=dest,
            destination_institution=dest.institution if dest else "No verified account",
            destination_masked=dest.account_masked if dest else "—",
            payment_count=len(payments),
            note=None if dest else "Add and verify a settlement account to receive this payout.",
            by_method=[{"key": k, "label": k, "gross": fmt(v[0]), "count": v[1]} for k, v in sorted(by_method.items())],
            sandbox=sandbox,
        )
        Payment.objects.filter(pk__in=[p.pk for p in payments]).update(
            settlement=s, settlement_status=Payment.Settlement.ON_HOLD if not dest else Payment.Settlement.PENDING
        )
        Refund.objects.filter(pk__in=[r.pk for r in late]).update(settlement=s)
        Refund.objects.filter(payment__in=payments, status=Refund.Status.COMPLETED, settlement__isnull=True).update(settlement=s)
        out.append(s)
    return out


def _payment_status_for(s: Settlement) -> str:
    from apps.payments.models import Payment

    return {
        Settlement.Status.PENDING: Payment.Settlement.PENDING,
        Settlement.Status.PROCESSING: Payment.Settlement.PROCESSING,
        Settlement.Status.SETTLED: Payment.Settlement.SETTLED,
        Settlement.Status.FAILED: Payment.Settlement.FAILED,
        Settlement.Status.ON_HOLD: Payment.Settlement.ON_HOLD,
    }[s.status]


ALLOWED = {
    Settlement.Status.PENDING: {
        Settlement.Status.PROCESSING,
        Settlement.Status.ON_HOLD,
        Settlement.Status.SETTLED,
        Settlement.Status.FAILED,
    },
    Settlement.Status.ON_HOLD: {Settlement.Status.PENDING},
    Settlement.Status.PROCESSING: {Settlement.Status.SETTLED, Settlement.Status.FAILED, Settlement.Status.ON_HOLD},
    Settlement.Status.FAILED: {Settlement.Status.PENDING},
    Settlement.Status.SETTLED: set(),
}


@transaction.atomic
def set_status(
    s: Settlement, to: str, *, actor=None, provider_reference: str | None = None, note: str | None = None, request=None
) -> Settlement:
    """Finance/admin or a reconciled settlement report moves a batch. SETTLED needs the provider's reference."""
    from apps.ledger.services import post_settlement
    from apps.payments.models import Payment

    s = Settlement.objects.select_for_update().get(pk=s.pk)
    if to not in ALLOWED[s.status]:
        raise Conflict(f"A {s.status.lower()} settlement cannot become {to.lower()}.")
    if to == Settlement.Status.SETTLED and not provider_reference:
        raise Validation("A settlement is only marked settled with the provider's payout reference.")
    if to == Settlement.Status.PENDING and s.status == Settlement.Status.ON_HOLD:
        dest = SettlementAccount.objects.filter(merchant=s.merchant, primary=True, status=SettlementAccount.Status.VERIFIED).first()
        if dest is None:
            raise Conflict("No verified primary settlement account.")
        s.destination, s.destination_institution, s.destination_masked = dest, dest.institution, dest.account_masked
    s.status = to
    if provider_reference:
        s.provider_reference = provider_reference
    if note:
        s.note = note[:300]
    if to == Settlement.Status.SETTLED:
        s.settled_at = timezone.now()
    s.save()
    Payment.objects.filter(settlement=s).update(settlement_status=_payment_status_for(s))
    if to == Settlement.Status.SETTLED:
        post_settlement(s, list(Payment.objects.filter(settlement=s).select_related("provider")))
        from apps.notifications.services import notify

        notify(
            s.merchant,
            "SETTLEMENT",
            "Settlement paid",
            f"{s.currency} {fmt(s.net)} was paid to {s.destination_institution} {s.destination_masked}.",
            target=("settlement", s.id),
            permission="VIEW_SETTLEMENTS",
        )
    audit.record(
        f"settlement.{to.lower()}",
        request=request,
        actor_type="ADMIN" if actor else "SYSTEM",
        user=actor,
        merchant=s.merchant,
        obj=s,
        data={"providerReference": provider_reference},
    )
    return s


def summary(merchant) -> dict:
    from django.db.models import Sum

    from apps.payments.models import Payment

    def total(status):
        return Settlement.objects.filter(merchant=merchant, status=status).aggregate(s=Sum("net"))["s"] or ZERO

    unsettled = Payment.objects.filter(
        merchant=merchant, status=Payment.Status.SUCCESSFUL, verified=True, settlement_status=Payment.Settlement.UNSETTLED
    )
    agg = unsettled.aggregate(n=Sum("net"), r=Sum("refunded_amount"))
    nxt = (
        Settlement.objects.filter(merchant=merchant, status__in=[Settlement.Status.PENDING, Settlement.Status.PROCESSING])
        .order_by("expected_at")
        .first()
    )
    last30 = (
        Settlement.objects.filter(
            merchant=merchant, status=Settlement.Status.SETTLED, settled_at__gte=timezone.now() - timedelta(days=30)
        ).aggregate(s=Sum("net"))["s"]
        or ZERO
    )
    return {
        "currency": merchant.currency,
        "unsettled": fmt((agg["n"] or ZERO) - (agg["r"] or ZERO)),
        "pending": fmt(total(Settlement.Status.PENDING)),
        "processing": fmt(total(Settlement.Status.PROCESSING)),
        "settledLast30": fmt(last30),
        "onHold": fmt(total(Settlement.Status.ON_HOLD)),
        "nextExpectedAt": iso(nxt.expected_at) if nxt else None,
    }


def add_account(c, body: dict, request=None) -> SettlementAccount:
    a = SettlementAccount.objects.create(
        merchant=c.merchant,
        kind=body["kind"],
        institution=body["institution"],
        account_name=body["accountName"],
        account_number=body["accountNumber"].replace(" ", ""),
        account_masked=mask_account(body["accountNumber"]),
    )
    audit.by_staff(
        c,
        request,
        "settlement_account.added",
        obj=a,
        activity="SETTLEMENT_ACCOUNT_CHANGED",
        detail=f"Added {a.institution} {a.account_masked}",
    )
    from apps.notifications.services import notify

    notify(
        c.merchant,
        "SECURITY",
        "Settlement account added",
        f"{a.institution} {a.account_masked} was added and is being verified. If this wasn't you, contact Welipa support now.",
        permission="MANAGE_SETTLEMENT_ACCOUNTS",
    )
    return a


def _decimal(v) -> Decimal:
    return Decimal(v)
