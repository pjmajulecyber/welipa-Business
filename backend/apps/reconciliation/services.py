from django.db import IntegrityError, transaction
from django.utils import timezone

from common.money import fmt
from common.timeutil import iso

from .models import ReconAuditEntry, ReconException


def _jsonable(d):
    if d is None:
        return None
    return {k: (iso(v) if hasattr(v, "isoformat") else v) for k, v in d.items()}


def welipa_side(p) -> dict:
    from apps.payments.presenters import wire_status

    return {"source": "WELIPA", "reference": p.reference, "amount": fmt(p.amount), "status": wire_status(p), "at": iso(p.created_at)}


def open_exception(
    merchant, type_: str, summary: str, *, payment=None, settlement=None, external=None, key: str, currency=None, difference=None
) -> ReconException:
    """Idempotent by key: re-detection of the same problem does not create a second exception."""
    existing = ReconException.objects.filter(dedupe_key=key).first()
    if existing:
        return existing
    if difference is None and external and payment is not None and external.get("amount") is not None:
        from decimal import Decimal

        difference = Decimal(external["amount"]) - payment.amount
    try:
        with transaction.atomic():
            x = ReconException.objects.create(
                merchant=merchant,
                type=type_,
                currency=currency or merchant.currency,
                payment=payment,
                settlement=settlement,
                branch=payment.branch if payment is not None else None,
                welipa_record=welipa_side(payment) if payment is not None else None,
                external_record=_jsonable(external),
                difference=difference,
                summary=summary[:300],
                dedupe_key=key,
            )
            ReconAuditEntry.objects.create(exception=x, actor_name="Welipa reconciliation", action="DETECTED", note=summary[:500])
    except IntegrityError:
        return ReconException.objects.get(dedupe_key=key)
    from apps.notifications.services import notify

    notify(merchant, "RECONCILIATION", "Reconciliation exception", summary[:400], target=("exception", x.id), permission="RECONCILE")
    return x


def present(x: ReconException) -> dict:
    return {
        "id": str(x.id),
        "type": x.type,
        "status": x.status,
        "currency": x.currency,
        "detectedAt": iso(x.detected_at),
        "paymentId": str(x.payment_id) if x.payment_id else None,
        "settlementId": str(x.settlement_id) if x.settlement_id else None,
        "branchId": str(x.branch_id) if x.branch_id else None,
        "welipaRecord": x.welipa_record,
        "externalRecord": x.external_record,
        "difference": fmt(x.difference) if x.difference is not None else None,
        "summary": x.summary,
        "audit": [{"at": iso(a.at), "actor": a.actor_name, "action": a.action, "note": a.note} for a in x.audit.all()],
        "resolution": {"code": x.resolution_code, "note": x.resolution_note, "by": x.resolved_by_name, "at": iso(x.resolved_at)}
        if x.status == "RESOLVED"
        else None,
    }


def act(x: ReconException, action: str, *, actor_name: str, actor=None, note: str | None = None, code: str | None = None) -> ReconException:
    """Append-only: actions add audit entries and change the exception's state; payments are never edited."""
    from common.exceptions import Conflict

    with transaction.atomic():
        x = ReconException.objects.select_for_update().get(pk=x.pk)
        S = ReconException.Status
        if action == "NOTE":
            ReconAuditEntry.objects.create(exception=x, actor_name=actor_name, actor=actor, action="NOTE", note=note)
        elif action == "INVESTIGATE":
            if x.status == S.RESOLVED:
                raise Conflict("Reopen the exception first.")
            x.status = S.INVESTIGATING
            ReconAuditEntry.objects.create(
                exception=x, actor_name=actor_name, actor=actor, action="STATUS_CHANGED", note=note or "Marked as investigating"
            )
        elif action == "RESOLVE":
            if x.status == S.RESOLVED:
                raise Conflict("Already resolved.")
            x.status, x.resolution_code, x.resolution_note, x.resolved_by_name, x.resolved_at = (
                S.RESOLVED,
                code,
                note,
                actor_name,
                timezone.now(),
            )
            ReconAuditEntry.objects.create(exception=x, actor_name=actor_name, actor=actor, action="RESOLVED", note=note)
        elif action == "REOPEN":
            if x.status != S.RESOLVED:
                raise Conflict("Only resolved exceptions can be reopened.")
            x.status, x.resolution_code, x.resolution_note, x.resolved_by_name, x.resolved_at = S.OPEN, None, None, None, None
            ReconAuditEntry.objects.create(exception=x, actor_name=actor_name, actor=actor, action="REOPENED", note=note)
        x.save()
    return x


def import_statement(
    *, source: str, name: str, provider=None, merchant=None, period_start, period_end, rows: list[dict], user=None, file_name: str = ""
):
    """rows: {reference, amount (str), currency, status, occurredAt (datetime), kind}. Then matches."""
    from decimal import Decimal

    from .models import StatementImport, StatementLine

    with transaction.atomic():
        st = StatementImport.objects.create(
            source=source,
            name=name,
            provider=provider,
            merchant=merchant,
            period_start=period_start,
            period_end=period_end,
            imported_by=user,
            file_name=file_name,
            record_count=len(rows),
        )
        StatementLine.objects.bulk_create(
            [
                StatementLine(
                    statement=st,
                    reference=r["reference"],
                    kind=r.get("kind", "PAYMENT"),
                    amount=Decimal(r["amount"]),
                    currency=r["currency"],
                    status=r.get("status", "COMPLETED"),
                    occurred_at=r["occurredAt"],
                    raw={k: str(v) for k, v in r.items()},
                )
                for r in rows
            ]
        )
    match_statement(st)
    return st


def match_statement(st):
    """Compare a provider/acquirer/settlement statement with WELIPA records and open exceptions."""
    from collections import Counter

    from apps.payments.models import Payment
    from apps.settlements.models import Settlement

    lines = list(st.lines.all())
    counts = Counter((ln.kind, ln.reference) for ln in lines)
    for ln in lines:
        if st.source == "SETTLEMENT":
            s = (
                Settlement.objects.filter(provider_reference=ln.reference).first()
                or Settlement.objects.filter(reference=ln.reference).first()
            )
            if s is None:
                continue
            ln.matched_settlement = s
            ln.save(update_fields=["matched_settlement"])
            if ln.amount != s.net:
                open_exception(
                    s.merchant,
                    "SETTLEMENT_DISCREPANCY",
                    f"Settlement {s.reference}: report shows {fmt(ln.amount)}, expected {fmt(s.net)}.",
                    settlement=s,
                    external={
                        "source": "SETTLEMENT",
                        "reference": ln.reference,
                        "amount": fmt(ln.amount),
                        "status": ln.status,
                        "at": ln.occurred_at,
                    },
                    key=f"SETTLEMENT_DISCREPANCY:{s.id}:{ln.reference}",
                    difference=ln.amount - s.net,
                )
            continue
        ext = {"source": st.source, "reference": ln.reference, "amount": fmt(ln.amount), "status": ln.status, "at": ln.occurred_at}
        qs = Payment.objects.filter(provider_reference=ln.reference) | Payment.objects.filter(acquirer_reference=ln.reference)
        if st.provider_id:
            qs = qs.filter(provider_id=st.provider_id)
        p = qs.first()
        if counts[(ln.kind, ln.reference)] > 1 and p is not None:
            open_exception(
                p.merchant,
                "DUPLICATE",
                f"{ln.reference} appears {counts[(ln.kind, ln.reference)]} times in {st.name}.",
                payment=p,
                external=ext,
                key=f"DUPLICATE:{st.id}:{ln.reference}",
            )
        if p is None:
            m = st.merchant
            if m is not None and ln.kind == "PAYMENT":
                open_exception(
                    m,
                    "UNMATCHED_PROVIDER",
                    f"{st.name} has {ln.reference} ({fmt(ln.amount)}) with no WELIPA payment.",
                    external=ext,
                    key=f"UNMATCHED_PROVIDER:{st.id}:{ln.reference}",
                    currency=ln.currency,
                )
            continue
        ln.matched_payment = p
        ln.save(update_fields=["matched_payment"])
        if ln.kind == "REFUND":
            if p.refunded_amount < ln.amount:
                open_exception(
                    p.merchant,
                    "REFUND_DISCREPANCY",
                    f"Provider refunded {fmt(ln.amount)} on {p.reference}; WELIPA recorded {fmt(p.refunded_amount)}.",
                    payment=p,
                    external=ext,
                    key=f"REFUND_DISCREPANCY:{p.id}:{ln.reference}",
                )
            continue
        if ln.kind == "REVERSAL":
            open_exception(
                p.merchant, "REVERSAL", f"Provider reversed {p.reference}.", payment=p, external=ext, key=f"REVERSAL:{p.id}:{ln.reference}"
            )
            continue
        if ln.amount != p.amount:
            open_exception(
                p.merchant,
                "AMOUNT_MISMATCH",
                f"{st.name} shows {fmt(ln.amount)} for {p.reference} ({fmt(p.amount)} in WELIPA).",
                payment=p,
                external=ext,
                key=f"AMOUNT_MISMATCH:{p.id}:{ln.reference}",
            )
        elif p.status != Payment.Status.SUCCESSFUL:
            open_exception(
                p.merchant,
                "MISSING_CONFIRMATION",
                f"Provider shows {p.reference} completed; WELIPA has no verified confirmation.",
                payment=p,
                external=ext,
                key=f"MISSING_CONFIRMATION:{p.id}",
            )
    # WELIPA payments in the statement window that the statement does not contain.
    if st.source in ("PROVIDER", "ACQUIRER") and st.provider_id:
        refs_in = {ln.reference for ln in lines}
        qs = Payment.objects.filter(
            provider_id=st.provider_id,
            status=Payment.Status.SUCCESSFUL,
            completed_at__gte=st.period_start,
            completed_at__lt=st.period_end,
            sandbox=False,
        )
        if st.merchant_id:
            qs = qs.filter(merchant_id=st.merchant_id)
        for p in qs:
            if (p.provider_reference or p.acquirer_reference) not in refs_in:
                open_exception(
                    p.merchant,
                    "UNMATCHED_WELIPA",
                    f"{p.reference} is verified in WELIPA but missing from {st.name}.",
                    payment=p,
                    key=f"UNMATCHED_WELIPA:{p.id}:{st.id}",
                )


def run(merchant=None):
    """Scheduled sweep: stuck payments become exceptions; returns run stats."""
    from datetime import timedelta

    from django.conf import settings

    from apps.payments.models import Payment

    from .models import ReconRun

    r = ReconRun.objects.create(merchant=merchant)
    qs = Payment.objects.filter(created_at__gte=timezone.now() - timedelta(days=30))
    if merchant:
        qs = qs.filter(merchant=merchant)
    for p in qs.filter(status=Payment.Status.RECONCILING):
        open_exception(
            p.merchant,
            "MISSING_CONFIRMATION",
            f"{p.reference} has no final answer from the provider.",
            payment=p,
            key=f"MISSING_CONFIRMATION:{p.id}",
        )
    stuck = qs.filter(
        status__in=[Payment.Status.UNKNOWN, Payment.Status.PROCESSING], created_at__lte=timezone.now() - settings.PAYMENT_UNRESOLVED_AFTER
    )
    for p in stuck:
        open_exception(
            p.merchant,
            "MISSING_CONFIRMATION",
            f"{p.reference} has no final answer from the provider.",
            payment=p,
            key=f"MISSING_CONFIRMATION:{p.id}",
        )
    r.total_records = qs.count()
    open_payments = set(
        ReconException.objects.exclude(status="RESOLVED").exclude(payment__isnull=True).values_list("payment_id", flat=True)
    )
    r.matched = qs.exclude(id__in=open_payments).count()
    r.exceptions_found = ReconException.objects.filter(detected_at__gte=r.started_at).count()
    r.finished_at = timezone.now()
    r.save()
    return r
