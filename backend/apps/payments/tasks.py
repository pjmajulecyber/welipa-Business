import logging

from celery import shared_task
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from . import engine
from .models import Payment, PaymentLink

log = logging.getLogger("welipa.payments")
S = Payment.Status


@shared_task
def requery_unresolved(limit: int = 200) -> dict:
    """Query providers for payments without a final answer. Never starts a new charge."""
    now = timezone.now()
    done = {"queried": 0, "reconciling": 0, "expired": 0}
    due = Payment.objects.filter(
        status__in=[S.PENDING, S.AWAITING_AUTHORIZATION, S.PROCESSING, S.UNKNOWN], next_check_at__lte=now
    ).order_by("next_check_at")[:limit]
    for p in due:
        try:
            if p.sandbox:
                engine.refresh(p)
            else:
                engine.requery(p, force=True)
            done["queried"] += 1
        except Exception:  # one bad payment must not stop the sweep
            log.exception("requery failed for %s", p.reference)
    stale = Payment.objects.filter(
        status__in=[S.PENDING, S.AWAITING_AUTHORIZATION, S.PROCESSING, S.UNKNOWN], created_at__lte=now - settings.PAYMENT_UNRESOLVED_AFTER
    )
    for p in stale.exclude(method=Payment.Method.QR)[:limit]:
        with transaction.atomic():
            p2 = engine._lock(p)
            if p2.status in (S.PENDING, S.AWAITING_AUTHORIZATION, S.PROCESSING, S.UNKNOWN):
                engine.to_reconciling(p2, "MISSING_CONFIRMATION", "No confirmation from the provider within the expected time.")
                done["reconciling"] += 1
    for p in Payment.objects.filter(
        status__in=[S.CREATED, S.AWAITING_AUTHORIZATION], method__in=["CARD_SOFTPOS", "QR"], expires_at__lte=now
    )[:limit]:
        if p.method == "QR":
            engine.requery(p, force=True)
        engine.expire_if_due(p)
        done["expired"] += 1
    return done


@shared_task
def expire_links() -> int:
    return PaymentLink.objects.filter(status=PaymentLink.Status.ACTIVE, expires_at__lte=timezone.now()).update(
        status=PaymentLink.Status.EXPIRED
    )
