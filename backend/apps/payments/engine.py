"""
The Welipa Payment Engine: one place that moves a payment through its lifecycle.

Orchestration of a payment (each step is enforced here or in the view that calls it):
   1. authenticate the session            2. check ACCEPT_PAYMENTS permission
   3. resolve merchant from the session    4. check merchant approval (KYB) and restrictions
   5. check branch access and settings     6. validate amount, currency and customer phone
   7. idempotency (same key → same intent) 8. risk limits and velocity
   9. resolve provider + merchant config   10. quote and freeze fees
  11. persist the intent (CREATED)        12. call the provider (request only)
  13. record the acknowledgement          14. receive callback / query status, VERIFY
  15. finalise: ledger, receipt, sale/link, notifications

Rules: an acknowledgement is not a payment; SUCCESSFUL needs verification (the database
refuses otherwise); an unresolved payment is queried, never charged again; amount, destination
and fees are never changed after creation; a mismatch goes to reconciliation.
"""

import hashlib
import logging
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.fees.services import quote
from apps.merchants.models import Branch, Merchant
from apps.providers import capabilities as caps
from apps.providers.models import Provider
from apps.providers.registry import KIND, Unavailable, providers_for, resolve
from apps.risk.services import check_payment, phone_hash
from common import phone as phones
from common import refs
from common.crypto import constant_time_equals, hash_secret, token
from common.exceptions import ApiError, Conflict, Forbidden, NotFound, Validation
from common.money import fmt
from integrations.base.adapters import IntegrationPending, ProviderError, ProviderUnreachable, StatusResult

from . import idempotency
from .models import Payment, PaymentEvent, PaymentLink, ProviderEvent, Refund

log = logging.getLogger("welipa.payments")
S = Payment.Status

# ---------------------------------------------------------------- helpers


def _event(p: Payment, source: str, note: str | None, status: str | None = None):
    from .presenters import wire_status

    PaymentEvent.objects.create(payment=p, status=status or wire_status(p), source=source, note=(note or None) and note[:300])


def _set(p: Payment, status: str, source: str, note: str | None, **fields):
    p.status = status
    for k, v in fields.items():
        setattr(p, k, v)
    p.save()
    _event(p, source, note)


def _record_response(p: Payment, kind: str, raw: dict, outcome: str):
    """Keep the provider's own answer (codes and messages, already redacted) for support and audit.

    Callbacks are stored on arrival; this covers WELIPA's outbound calls (STK Push, status query),
    whose original errorCode / ResultCode would otherwise be lost once translated for the cashier.
    """
    if not raw:
        return
    ProviderEvent.objects.create(
        provider=p.provider,
        kind=kind,
        dedupe_key=f"{kind.lower()}:{p.id}:{token(8)}",
        payment=p,
        payload=raw,
        authentic=True,
        processed_at=timezone.now(),
        outcome=outcome[:200],
    )


def _lock(p: Payment) -> Payment:
    return (
        Payment.objects.select_for_update(of=("self",))
        .select_related("merchant", "provider", "provider_config", "branch", "cashier")
        .get(pk=p.pk)
    )


def _reference(sandbox: bool, tz: str) -> str:
    for _ in range(10):
        ref = refs.reference("DEMO" if sandbox else "WLP", tz)
        if not Payment.objects.filter(reference=ref).exists():
            return ref
    raise RuntimeError("Could not allocate a payment reference")


def _backoff(n: int) -> timedelta:
    return timedelta(seconds=min(600, 30 * (2 ** max(0, n - 1))))


def _raise_unavailable(av: dict):
    reason = av["reason"]
    if reason == "PROVIDER_DOWN":
        raise ApiError("PROVIDER_UNAVAILABLE", "The provider is not responding right now.", status=503)
    if reason == "KYB_REQUIRED":
        raise ApiError("KYB_REQUIRED", "Your business must be verified before it can collect payments.", status=403)
    if reason == "DEVICE_NOT_ELIGIBLE":
        raise ApiError("DEVICE_NOT_ELIGIBLE", "This device is not activated for Tap to Pay.", status=409)
    if reason == "NO_PERMISSION":
        raise Forbidden()
    raise ApiError("METHOD_UNAVAILABLE", "This payment method is not available.", status=409, details={"reason": reason})


def adapter_for(p: Payment):
    """The adapter that served this payment (same provider, same configuration mode)."""
    from apps.providers.registry import _adapter, _simulated

    kind = KIND[p.method]
    if p.sandbox and (p.provider_config is None or p.provider_config.mode == "SIMULATED"):
        if not settings.SANDBOX_PROVIDERS_ENABLED:
            raise IntegrationPending("Simulated payments cannot be checked in this environment.")
        return _simulated(kind), p.provider_config
    return _adapter(p.provider, kind, p.sandbox), p.provider_config


# ---------------------------------------------------------------- create


@transaction.atomic
def _persist(
    c,
    merchant,
    branch,
    method,
    provider,
    resolved,
    amount,
    currency,
    description,
    key,
    body,
    *,
    phone=None,
    link=None,
    sale=None,
    cashier=None,
    device=None,
) -> Payment:
    fees = quote(merchant, method, provider, amount)
    p = Payment.objects.create(
        reference=_reference(resolved.sandbox, merchant.time_zone),
        merchant=merchant,
        branch=branch,
        cashier=cashier or c.employee,
        device=device if device is not None else (c.device if c else None),
        sale=sale,
        link=link,
        method=method,
        provider=provider,
        provider_config=resolved.config,
        amount=amount,
        currency=currency,
        fee=fees["total"],
        provider_fee=fees["providerFee"],
        welipa_fee=fees["welipaFee"],
        net=amount - fees["total"],
        fee_snapshot=fees["snapshot"],
        description=description,
        sandbox=resolved.sandbox,
        customer_phone=phone,
        customer_phone_hash=phone_hash(phone) if phone else "",
        customer_phone_masked=phones.mask(phone) if phone else None,
        sandbox_hint=phone[-4:] if (phone and resolved.sandbox) else "",
    )
    _event(p, "CASHIER" if c else "SYSTEM", None)
    if key:
        idempotency.remember(merchant, "payments", key, body, p.id)
    return p


def create_payment(c, body: dict, key: str, request=None) -> tuple[Payment, bool]:
    merchant: Merchant = c.merchant
    fp = body.pop("_fingerprint", None) or body
    prior = idempotency.lookup(merchant, "payments", key, fp)
    if prior:
        p = Payment.objects.filter(id=prior.resource_id, merchant=merchant).first()
        if p:
            return p, True
    method = body["method"]
    branch = Branch.objects.filter(id=body["branchId"], merchant=merchant).first()
    if branch is None or not c.employee.branch_allowed(branch.id):
        raise Forbidden("You are not assigned to this branch.")
    if body["currency"] != merchant.currency:
        raise Validation("Wrong currency", {"fields": {"currency": [f"This business collects in {merchant.currency}."]}})
    amount = body["amount"]
    av = caps.method_availability(c, merchant, branch, method)
    phone = None
    if method == "MOBILE_MONEY":
        phone = body["customerPhone"]
        provider = Provider.objects.filter(id=body["providerId"], country=merchant.country).first()
        if provider is None or "MOBILE_MONEY" not in provider.methods:
            raise ApiError("METHOD_UNAVAILABLE", "Provider not available", status=409)
        if not av["available"]:
            _raise_unavailable(av)
        if not phones.is_mobile(phone, merchant.country_id):
            raise ApiError("INVALID_PHONE", "Enter the customer's mobile money number.", status=422)
        try:
            resolved = resolve(merchant, provider, "mobile_money", branch)
        except Unavailable as u:
            if u.reason == "PROVIDER_DOWN":
                raise ApiError("PROVIDER_UNAVAILABLE", u.note, status=503)
            raise ApiError("METHOD_UNAVAILABLE", u.note, status=409, details={"reason": u.reason})
    else:
        if not av["available"]:
            _raise_unavailable(av)
        provider, resolved = _first_resolvable(merchant, method, branch)
    if amount != amount.to_integral_value() and provider.integration == Provider.Integration.DARAJA:
        raise Validation("M-Pesa accepts whole shillings only.", {"fields": {"amount": ["Use a whole amount."]}})
    check_payment(merchant, amount, customer_phone=phone)
    sale = None
    if body.get("saleId"):
        from apps.sales.models import Sale

        sale = Sale.objects.filter(id=body["saleId"], merchant=merchant, status=Sale.Status.OPEN).first()
        if sale is None or sale.total != amount:
            raise Validation("The sale is not open or its total differs from the amount.")
    p = _persist(
        c, merchant, branch, method, provider, resolved, amount, body["currency"], body.get("description"), key, fp, phone=phone, sale=sale
    )
    audit.by_staff(
        c,
        request,
        "payment.requested",
        obj=p,
        activity="PAYMENT_REQUESTED",
        detail=f"{method} {p.currency} {fmt(amount)}",
        branch=branch,
        data={"sandbox": p.sandbox},
    )
    if method == "MOBILE_MONEY":
        _start_mobile_money(p, resolved.adapter, phone)
    elif method == "CARD_SOFTPOS":
        _start_card(p, resolved.adapter)
    elif method == "QR":
        _start_qr(p, resolved.adapter, body.get("expiresInSeconds", 300))
    p.refresh_from_db()
    return p, False


def _first_resolvable(merchant, method, branch):
    last = None
    for prov in providers_for(merchant, method):
        try:
            return prov, resolve(merchant, prov, KIND[method], branch)
        except Unavailable as u:
            last = u
    raise ApiError(
        "METHOD_UNAVAILABLE",
        last.note if last else "This payment method is not available.",
        status=409,
        details={"reason": last.reason if last else "INTEGRATION_PENDING"},
    )


def callback_url(p: Payment, raw_token: str) -> str:
    """Where Safaricom posts the STK result: <base>/<payment id>/<per-payment secret>.

    Daraja refuses callback URLs containing words such as "mpesa" or "safaricom", so the default path is
    /api/v1/payments/daraja/callback/. DARAJA_CALLBACK_URL overrides the base (public HTTPS)."""
    base = settings.DARAJA_CALLBACK_URL or f"{settings.PUBLIC_BASE_URL.rstrip('/')}/api/v1/payments/daraja/callback"
    return f"{base.rstrip('/')}/{p.id}/{raw_token}"


def _start_mobile_money(p: Payment, adapter, phone: str):
    raw = token(24)
    Payment.objects.filter(pk=p.pk).update(callback_token_hash=hash_secret(raw))
    p.callback_token_hash = hash_secret(raw)
    try:
        res = adapter.initiate_collection(p, p.provider_config, phone, callback_url(p, raw))
    except ProviderError as e:
        with transaction.atomic():
            p = _lock(p)
            _record_response(p, "STK_PUSH_RESPONSE", e.raw, f"refused:{e.code}")
            _set(
                p,
                S.FAILED,
                "PROVIDER",
                f"Request refused by {p.provider.label}",
                failure_code=e.code[:40],
                failure_reason=e.message[:300],
                settlement_status=Payment.Settlement.NOT_APPLICABLE,
            )
        _notify_payment(p, "PAYMENT_FAILED", "Payment not completed", f"{p.reference}: {p.failure_reason}")
        return
    except (ProviderUnreachable, IntegrationPending) as e:
        # We don't know whether the prompt reached the customer: query, never send a second one.
        with transaction.atomic():
            p = _lock(p)
            _set(
                p,
                S.UNKNOWN,
                "WELIPA",
                "No answer from the provider. Checking the status before anything else.",
                next_check_at=timezone.now() + timedelta(seconds=20),
            )
        log.warning("STK push outcome unknown for %s: %s", p.reference, type(e).__name__)
        return
    with transaction.atomic():
        p = _lock(p)
        p.provider_request_id = res.provider_request_id
        p.merchant_request_id = res.merchant_request_id
        _record_response(p, "STK_PUSH_RESPONSE", res.raw, "accepted")
        _set(p, S.PENDING, "WELIPA", f"Payment request sent to {p.provider.label}")
        _set(
            p,
            S.AWAITING_AUTHORIZATION,
            "PROVIDER",
            "Customer prompted on their phone",
            next_check_at=timezone.now() + settings.STK_QUERY_AFTER,
        )


def _start_card(p: Payment, adapter):
    try:
        session = adapter.create_session(p, p.provider_config)
    except (IntegrationPending, ProviderError, ProviderUnreachable) as e:
        with transaction.atomic():
            p = _lock(p)
            _set(p, S.FAILED, "ACQUIRER", "Card session could not be started", failure_code="SESSION_FAILED", failure_reason=str(e)[:300])
        raise ApiError("METHOD_UNAVAILABLE", "Tap to Pay could not start. Use another payment method.", status=409)
    with transaction.atomic():
        p = _lock(p)
        p.softpos_session = session
        p.expires_at = timezone.now() + timedelta(minutes=2)
        p.save()


def _start_qr(p: Payment, adapter, expires_in: int):
    payload, scheme = adapter.dynamic_qr(p, p.provider_config)
    with transaction.atomic():
        p = _lock(p)
        p.qr_payload, p.qr_scheme = payload, scheme
        _set(
            p,
            S.AWAITING_AUTHORIZATION,
            "WELIPA",
            "Dynamic QR shown to the customer",
            expires_at=timezone.now() + timedelta(seconds=expires_in),
            next_check_at=timezone.now() + timedelta(seconds=10),
        )


# ---------------------------------------------------------------- outcomes


def _notify_payment(p: Payment, kind: str, title: str, body: str):
    from apps.notifications.services import notify_employee
    from apps.team.models import Employee

    for e in Employee.objects.filter(merchant=p.merchant, status=Employee.Status.ACTIVE).select_related("custom_role"):
        sees = (
            e.id == p.cashier_id
            or e.can("VIEW_ALL_TRANSACTIONS")
            or (e.can("VIEW_BRANCH_TRANSACTIONS") and e.branches.filter(id=p.branch_id).exists())
        )
        if sees:
            notify_employee(e, kind, title, body, ("payment", p.id))


def mark_successful(
    p: Payment,
    *,
    verification: str,
    source: str,
    note: str,
    provider_reference: str | None = None,
    amount: Decimal | None = None,
    customer_name: str | None = None,
    card_scheme: str | None = None,
    card_last4: str | None = None,
    acquirer_reference: str | None = None,
):
    """Only path to SUCCESSFUL. Caller holds the row lock inside a transaction."""
    if p.status in (S.SUCCESSFUL, S.REVERSAL_PENDING, S.REVERSED):
        return p
    if amount is not None and Decimal(amount) != p.amount:
        to_reconciling(
            p,
            "AMOUNT_MISMATCH",
            f"Provider confirmed {fmt(amount)} for a {fmt(p.amount)} payment.",
            external_amount=Decimal(amount),
            external_reference=provider_reference,
        )
        return p
    if p.status in Payment.FINAL_FAILED:
        to_reconciling(
            p,
            "UNMATCHED_PROVIDER",
            f"Provider confirmed payment after WELIPA closed it as {p.status.lower()}.",
            external_amount=amount,
            external_reference=provider_reference,
        )
        return p
    if provider_reference and Payment.objects.filter(provider=p.provider, provider_reference=provider_reference).exclude(pk=p.pk).exists():
        to_reconciling(
            p,
            "DUPLICATE",
            f"Provider reference {provider_reference} is already used by another payment.",
            external_reference=provider_reference,
        )
        return p
    now = timezone.now()
    p.verified, p.verified_at, p.verification_source = True, now, verification
    p.provider_reference = provider_reference or p.provider_reference
    p.customer_name = customer_name or p.customer_name
    if card_scheme:
        p.card_scheme = card_scheme
    if card_last4:
        p.card_last4 = card_last4
    if acquirer_reference:
        p.acquirer_reference = acquirer_reference
    p.completed_at = now
    p.settlement_status = Payment.Settlement.UNSETTLED
    p.next_check_at = None
    p.softpos_session = None
    _set(p, S.SUCCESSFUL, source, note)
    _finalise_success(p)
    return p


def _finalise_success(p: Payment):
    from apps.ledger.services import post_capture
    from apps.merchants import services as merchant_services
    from apps.sales.services import complete_sale_for, issue_receipt

    post_capture(p)
    issue_receipt(p)
    complete_sale_for(p)
    if p.link_id:
        PaymentLink.objects.filter(pk=p.link_id, status=PaymentLink.Status.ACTIVE).update(
            status=PaymentLink.Status.PAID, paid_at=p.completed_at
        )
    if not p.sandbox and p.merchant.status == Merchant.Status.APPROVED:
        merchant_services.transition(p.merchant, Merchant.Status.ACTIVE, reason="First verified payment")
    audit.record(
        "payment.successful",
        actor_type="SYSTEM",
        merchant=p.merchant,
        obj=p,
        branch=p.branch,
        data={"verification": p.verification_source, "sandbox": p.sandbox},
    )
    _notify_payment(p, "PAYMENT_SUCCESS", "Payment received", f"{p.currency} {fmt(p.amount)} · {p.reference} · verified")


def mark_failed(p: Payment, code: str, reason: str, source: str, note: str | None = None):
    if p.status not in Payment.UNRESOLVED:
        return p
    _set(
        p,
        S.FAILED,
        source,
        note or reason,
        failure_code=code[:40],
        failure_reason=reason[:300],
        next_check_at=None,
        settlement_status=Payment.Settlement.NOT_APPLICABLE,
        softpos_session=None,
    )
    _notify_payment(p, "PAYMENT_FAILED", "Payment not completed", f"{p.reference}: {reason}")
    return p


def to_reconciling(p: Payment, exc_type: str, summary: str, *, external_amount=None, external_reference=None):
    from apps.reconciliation.services import open_exception

    if p.status != S.RECONCILING:
        _set(p, S.RECONCILING, "WELIPA", f"Sent to reconciliation: {summary}", next_check_at=timezone.now() + timedelta(minutes=30))
    ext = None
    if external_amount is not None or external_reference:
        ext = {
            "source": "PROVIDER" if p.method != "CARD_SOFTPOS" else "ACQUIRER",
            "reference": external_reference or "",
            "amount": fmt(external_amount or p.amount),
            "status": "COMPLETED",
            "at": timezone.now(),
        }
    open_exception(p.merchant, exc_type, summary, payment=p, external=ext, key=f"{exc_type}:{p.id}")
    _notify_payment(
        p, "PAYMENT_PENDING", "Payment needs checking", f"{p.reference}: no final answer yet. Don't hand over goods or charge again."
    )


def _apply_status(p: Payment, res: StatusResult, *, source: str, verification: str):
    if res.state == "SUCCESSFUL":
        cb = _callback_success(p)
        if cb:
            ref, amt, name = cb
            return mark_successful(
                p,
                verification="PROVIDER_CALLBACK",
                source="WELIPA",
                note="Confirmation verified with a status query",
                provider_reference=ref or res.provider_reference or None,
                amount=amt if amt is not None else res.amount,
                customer_name=res.customer_name or name,
            )
        return mark_successful(
            p,
            verification=verification,
            source="WELIPA",
            note="Status query: provider reports the payment completed",
            provider_reference=res.provider_reference or None,
            amount=res.amount,
            customer_name=res.customer_name or None,
        )
    if res.state == "FAILED":
        if _callback_success(p):
            to_reconciling(p, "MISSING_CONFIRMATION", "Provider callback said paid but the status query says failed.")
            return p
        return mark_failed(p, res.failure_code or "FAILED", res.failure_reason or "The payment did not go through.", source)
    # PENDING / UNKNOWN: keep checking with backoff; never charge again.
    p.check_count += 1
    p.next_check_at = timezone.now() + _backoff(p.check_count)
    if res.state == "UNKNOWN" and p.status not in (S.UNKNOWN, S.RECONCILING):
        _set(p, S.UNKNOWN, "WELIPA", "No confirmation yet. Checking with the provider.")
    else:
        p.save(update_fields=["check_count", "next_check_at", "updated_at"])
    return p


def _callback_success(p: Payment):
    """(receipt, amount, name) from an authentic success callback already received, if any."""
    from integrations.daraja.adapter import callback_items, parse_amount

    ev = (
        ProviderEvent.objects.filter(payment=p, kind="STK_CALLBACK", authentic=True, dedupe_key__endswith=":0")
        .order_by("received_at")
        .first()
    )
    if ev is None:
        return None
    items = callback_items(((ev.payload.get("Body") or {}).get("stkCallback")) or {})
    return items.get("MpesaReceiptNumber"), parse_amount(items.get("Amount")) if items.get("Amount") is not None else None, None


# ---------------------------------------------------------------- queries


def requery(p: Payment, *, actor=None, force=False) -> Payment:
    if p.status not in Payment.UNRESOLVED or p.status == S.CREATED and p.method != "QR":
        return p
    if not force and p.next_check_at and p.next_check_at > timezone.now() + timedelta(seconds=-1) and p.check_count > 0 and actor is None:
        return p
    try:
        adapter, cfg = adapter_for(p)
    except IntegrationPending:
        return p
    if p.method in ("MOBILE_MONEY", "PAYMENT_LINK") and not p.provider_request_id:
        # The prompt was never acknowledged: nothing to query by. Reconciliation decides after the window.
        return p
    with transaction.atomic():
        _event(_lock(p), "WELIPA", "Status query sent to the provider")
    try:
        res = adapter.query(p, cfg)
    except ProviderUnreachable:
        res = StatusResult("UNKNOWN")
    except (ProviderError, IntegrationPending) as e:
        log.warning("Status query failed for %s: %s", p.reference, getattr(e, "code", type(e).__name__))
        res = StatusResult("UNKNOWN", raw=getattr(e, "raw", None) or {})
    with transaction.atomic():
        p = _lock(p)
        _record_response(p, "STATUS_QUERY_RESPONSE", res.raw, res.state)
        if p.status not in Payment.UNRESOLVED:
            return p
        return _apply_status(
            p,
            res,
            source="PROVIDER" if p.method != "CARD_SOFTPOS" else "ACQUIRER",
            verification="STATUS_QUERY" if p.method != "CARD_SOFTPOS" else "ACQUIRER_RESPONSE",
        )


def refresh(p: Payment) -> Payment:
    """
    Development/sandbox only: lets simulated providers 'call back' and simulated refunds finish
    while the app polls, without a worker. Real providers are handled by callbacks and tasks.
    """
    if not (p.sandbox and (settings.SANDBOX_PROVIDERS_ENABLED or settings.PAYMENT_MODE == "daraja_sandbox")):
        return p
    now = timezone.now()
    if p.method in ("MOBILE_MONEY", "PAYMENT_LINK") and p.status in (S.AWAITING_AUTHORIZATION, S.PENDING) and p.provider_config is None:
        adapter, _ = adapter_for(p)
        payload = adapter.callback_due(p)
        if payload:
            from integrations.sandbox.adapter import scenario_of

            process_stk_callback(p, payload, authentic=True)
            if scenario_of(p) == "duplicate":
                process_stk_callback(Payment.objects.get(pk=p.pk), payload, authentic=True)
    p.refresh_from_db()
    if p.status in Payment.UNRESOLVED and p.next_check_at and p.next_check_at <= now:
        p = requery(p, force=True)
    if p.status == S.UNKNOWN and p.created_at + settings.PAYMENT_UNRESOLVED_AFTER <= now:
        with transaction.atomic():
            to_reconciling(_lock(p), "MISSING_CONFIRMATION", "No confirmation from the provider within the expected time.")
    expire_if_due(p)
    for r in p.refunds.filter(status=Refund.Status.PROCESSING, sandbox=True, due_at__lte=now):
        complete_refund(r, f"DEMO-RF{refs.code(6)}", note="Simulated refund completed (sandbox)")
    p.refresh_from_db()
    return p


def expire_if_due(p: Payment):
    now = timezone.now()
    if p.expires_at and p.expires_at <= now and p.status in (S.CREATED, S.AWAITING_AUTHORIZATION) and p.method in ("CARD_SOFTPOS", "QR"):
        with transaction.atomic():
            p2 = _lock(p)
            if p2.status in (S.CREATED, S.AWAITING_AUTHORIZATION):
                _set(
                    p2,
                    S.EXPIRED,
                    "WELIPA",
                    "Payment request expired before the customer paid",
                    next_check_at=None,
                    softpos_session=None,
                    settlement_status=Payment.Settlement.NOT_APPLICABLE,
                )


# ---------------------------------------------------------------- callbacks


def verify_callback_token(p: Payment, raw: str) -> bool:
    return bool(p.callback_token_hash) and constant_time_equals(p.callback_token_hash, hash_secret(raw))


def process_stk_callback(p: Payment, payload: dict, *, authentic: bool, source_ip: str | None = None) -> str:
    """Store (deduplicated) then apply an STK callback. Returns a short outcome for logs."""
    from integrations.daraja.adapter import callback_items, interpret

    stk = ((payload or {}).get("Body") or {}).get("stkCallback") or {}
    checkout = str(stk.get("CheckoutRequestID", ""))
    code = str(stk.get("ResultCode", "")).strip()
    if not checkout or checkout != (p.provider_request_id or "") or code == "":
        return "ignored:mismatch"
    key = f"stk:{checkout}:{code}"
    with transaction.atomic():
        ev, created = ProviderEvent.objects.get_or_create(
            dedupe_key=key,
            defaults={
                "provider": p.provider,
                "kind": "STK_CALLBACK",
                "payment": p,
                "payload": _redact(payload),
                "source_ip": source_ip,
                "authentic": authentic,
            },
        )
        if p.provider_id:
            Provider.objects.filter(pk=p.provider_id).update(last_callback_at=timezone.now())
        if not created:
            ProviderEvent.objects.filter(pk=ev.pk).update(duplicates=ev.duplicates + 1)
            if ev.duplicates == 0:
                _event(_lock(p), "PROVIDER", "Duplicate confirmation received and ignored. The payment was counted once.")
            return "duplicate"
    with transaction.atomic():
        p = _lock(p)
        if code == "0":
            if p.status in (S.SUCCESSFUL, S.REVERSAL_PENDING, S.REVERSED):
                return "already_final"
            items = callback_items(stk)
            if p.status in Payment.UNRESOLVED:
                _set(p, S.PROCESSING, "PROVIDER", "Confirmation callback received. Verifying with the provider.")
            receipt = items.get("MpesaReceiptNumber")
        else:
            state, fcode, reason = interpret(code, stk.get("ResultDesc", ""))
            outcome = mark_failed(p, fcode, reason, "PROVIDER")
            ProviderEvent.objects.filter(pk=ev.pk).update(processed_at=timezone.now(), outcome=f"failed:{fcode}")
            return f"failed:{outcome.status}"
    # Verify the success callback with the provider before calling it paid.
    try:
        adapter, cfg = adapter_for(p)
        res = adapter.query(p, cfg)
    except (ProviderUnreachable, ProviderError, IntegrationPending):
        res = StatusResult("UNKNOWN")
    with transaction.atomic():
        p = _lock(p)
        if res.state == "SUCCESSFUL":
            from integrations.daraja.adapter import parse_amount

            items = callback_items(stk)
            mark_successful(
                p,
                verification="PROVIDER_CALLBACK",
                source="WELIPA",
                note="Confirmation verified",
                provider_reference=receipt or res.provider_reference or None,
                amount=parse_amount(items.get("Amount")) if items.get("Amount") is not None else res.amount,
                customer_name=res.customer_name or None,
            )
        elif res.state == "FAILED":
            to_reconciling(
                p, "MISSING_CONFIRMATION", "Provider callback said paid but the status query says failed.", external_reference=receipt
            )
        else:
            p.next_check_at = timezone.now() + timedelta(seconds=15)
            p.save(update_fields=["next_check_at", "updated_at"])
        ProviderEvent.objects.filter(pk=ev.pk).update(processed_at=timezone.now(), outcome=p.status)
    return p.status


def _redact(payload: dict) -> dict:
    """Keep what reconciliation needs; drop the customer's phone number from the stored payload."""
    import copy

    d = copy.deepcopy(payload or {})
    items = ((((d.get("Body") or {}).get("stkCallback") or {}).get("CallbackMetadata") or {}).get("Item")) or []
    for it in items:
        if isinstance(it, dict) and it.get("Name") == "PhoneNumber":
            it["Value"] = "redacted"
    return d


# ---------------------------------------------------------------- card


def softpos_result(c, p: Payment, sdk_token: str, request=None) -> Payment:
    if p.method != "CARD_SOFTPOS":
        raise Validation("Not a card payment")
    expire_if_due(p)
    p.refresh_from_db()
    if p.status == S.EXPIRED:
        raise ApiError("PAYMENT_EXPIRED", "This card payment expired. Start a new one.", status=409)
    if p.status != S.CREATED:
        return p  # repeated submission: no second authorisation
    key = "softpos:" + hashlib.sha256(sdk_token.encode()).hexdigest()
    with transaction.atomic():
        ev, created = ProviderEvent.objects.get_or_create(
            dedupe_key=key,
            defaults={"provider": p.provider, "kind": "SOFTPOS_RESULT", "payment": p, "payload": {"token": "redacted"}, "authentic": False},
        )
        if not created and ev.payment_id != p.id:
            raise Conflict("This card result belongs to another payment.")
        p = _lock(p)
        if p.status != S.CREATED:
            return p
        _set(p, S.PROCESSING, "ACQUIRER", "Card read by the certified SoftPOS kernel. Authorisation requested.", softpos_session=None)
    try:
        adapter, cfg = adapter_for(p)
        res = adapter.verify_result(p, sdk_token, cfg)
    except ProviderError as e:
        with transaction.atomic():
            mark_failed(_lock(p), e.code, "The card result could not be verified. No money was taken; try again.", "ACQUIRER")
        return Payment.objects.get(pk=p.pk)
    except (ProviderUnreachable, IntegrationPending):
        res = StatusResult("UNKNOWN")
    with transaction.atomic():
        p = _lock(p)
        ProviderEvent.objects.filter(pk=ev.pk).update(authentic=True, processed_at=timezone.now(), outcome=res.state)
        if res.card_scheme:
            p.card_scheme = res.card_scheme
        if res.card_last4:
            p.card_last4 = res.card_last4
        if res.state == "SUCCESSFUL":
            mark_successful(
                p,
                verification="ACQUIRER_RESPONSE",
                source="WELIPA",
                note="Acquirer approval verified",
                amount=res.amount,
                acquirer_reference=res.provider_reference or None,
            )
        elif res.state == "FAILED":
            mark_failed(
                p,
                res.failure_code or "CARD_DECLINED",
                res.failure_reason or "The card was declined.",
                "ACQUIRER",
                note="Declined by the card issuer",
            )
        else:
            _set(
                p,
                S.UNKNOWN,
                "ACQUIRER",
                "No answer from the acquirer. Checking the status; don't tap the card again.",
                next_check_at=timezone.now() + timedelta(seconds=10),
            )
    return Payment.objects.get(pk=p.pk)


# ---------------------------------------------------------------- cancel


def cancel(c, p: Payment, request=None) -> Payment:
    if p.method == "MOBILE_MONEY" or p.status not in (S.CREATED, S.AWAITING_AUTHORIZATION):
        raise ApiError("NOT_CANCELLABLE", "This payment can't be cancelled now.", status=409)
    if p.method == "QR":
        p = requery(p, force=True)  # a customer may already have paid
        if p.status not in (S.CREATED, S.AWAITING_AUTHORIZATION):
            raise ApiError("NOT_CANCELLABLE", "The customer has already paid or the payment is being confirmed.", status=409)
    with transaction.atomic():
        p = _lock(p)
        if p.status not in (S.CREATED, S.AWAITING_AUTHORIZATION):
            raise ApiError("NOT_CANCELLABLE", status=409)
        _set(
            p,
            S.CANCELLED,
            "CASHIER",
            "Cancelled at the till",
            next_check_at=None,
            softpos_session=None,
            settlement_status=Payment.Settlement.NOT_APPLICABLE,
        )
    audit.by_staff(c, request, "payment.cancelled", obj=p, branch=p.branch)
    return p


# ---------------------------------------------------------------- refunds


def request_refund(c, p: Payment, amount: Decimal, reason: str, key: str, body: dict, request=None) -> Refund:
    scope = f"refunds:{p.id}"
    prior = idempotency.lookup(c.merchant, scope, key, body)
    if prior:
        r = Refund.objects.filter(id=prior.resource_id, payment=p).first()
        if r:
            return r
    with transaction.atomic():
        p = _lock(p)
        if p.status != S.SUCCESSFUL or p.refunded_amount >= p.amount:
            raise ApiError("REFUND_NOT_ALLOWED", "Only completed payments can be refunded.", status=409)
        in_flight = sum((r.amount for r in p.refunds.filter(status__in=[Refund.Status.REQUESTED, Refund.Status.PROCESSING])), Decimal(0))
        remaining = p.amount - p.refunded_amount - in_flight
        if amount <= 0 or amount > remaining:
            raise ApiError(
                "REFUND_EXCEEDS_AMOUNT",
                "The refund is more than what can still be refunded.",
                status=422,
                details={"remaining": fmt(remaining)},
            )
        simulated = (
            p.sandbox and (p.provider_config is None or p.provider_config.mode == "SIMULATED") and settings.SANDBOX_PROVIDERS_ENABLED
        )
        r = Refund.objects.create(
            payment=p,
            amount=amount,
            currency=p.currency,
            reason=reason,
            requested_by=c.employee,
            sandbox=p.sandbox,
            status=Refund.Status.PROCESSING if simulated else Refund.Status.REQUESTED,
            due_at=timezone.now() + timedelta(seconds=6) if simulated else None,
        )
        idempotency.remember(c.merchant, scope, key, body, r.id)
        note = f"Refund of {p.currency} {fmt(amount)} requested"
        if not simulated:
            note += f". It completes when {p.provider.label if p.provider else 'the provider'} confirms it."
        _event(p, "CASHIER", note)
    audit.by_staff(
        c,
        request,
        "refund.requested",
        obj=r,
        activity="REFUND_REQUESTED",
        detail=f"{p.reference} · {p.currency} {fmt(amount)}",
        branch=p.branch,
    )
    return r


def complete_refund(r: Refund, provider_reference: str, *, note: str | None = None, actor=None) -> Refund:
    """The provider confirmed the refund (reference required). Updates totals and the ledger."""
    from apps.ledger.services import post_refund

    if not provider_reference:
        raise Validation("A provider reference is required to complete a refund.")
    with transaction.atomic():
        r = Refund.objects.select_for_update().get(pk=r.pk)
        if r.status in (Refund.Status.COMPLETED, Refund.Status.FAILED):
            return r
        p = _lock(r.payment)
        if p.refunded_amount + r.amount > p.amount:
            raise Conflict("Refund exceeds the payment amount")
        r.status, r.provider_reference, r.completed_at = Refund.Status.COMPLETED, provider_reference, timezone.now()
        r.save()
        p.refunded_amount += r.amount
        p.save(update_fields=["refunded_amount", "updated_at"])
        _event(p, "PROVIDER", note or f"Refund {provider_reference} completed")
        post_refund(r)
        from apps.sales.services import refund_sale_for

        refund_sale_for(p)
    audit.record(
        "refund.completed",
        actor_type="ADMIN" if actor else "SYSTEM",
        user=actor,
        merchant=p.merchant,
        obj=r,
        data={"providerReference": provider_reference},
    )
    _notify_payment(p, "REFUND", "Refund completed", f"Refund for {p.reference} has been sent to the customer.")
    return r


def fail_refund(r: Refund, reason: str, actor=None) -> Refund:
    with transaction.atomic():
        r = Refund.objects.select_for_update().get(pk=r.pk)
        if r.status in (Refund.Status.COMPLETED, Refund.Status.FAILED):
            return r
        r.status, r.failure_reason, r.completed_at = Refund.Status.FAILED, reason[:300], timezone.now()
        r.save()
        _event(_lock(r.payment), "PROVIDER", f"Refund failed: {reason}")
    audit.record(
        "refund.failed", actor_type="ADMIN" if actor else "SYSTEM", user=actor, merchant=r.payment.merchant, obj=r, data={"reason": reason}
    )
    return r


# ---------------------------------------------------------------- links


def create_link(c, body: dict, key: str, request=None) -> tuple[PaymentLink, bool]:
    merchant = c.merchant
    prior = idempotency.lookup(merchant, "links", key, body)
    if prior:
        lk = PaymentLink.objects.filter(id=prior.resource_id, merchant=merchant).first()
        if lk:
            return lk, True
    branch = Branch.objects.filter(id=body["branchId"], merchant=merchant).first()
    if branch is None or not c.employee.branch_allowed(branch.id):
        raise Forbidden("You are not assigned to this branch.")
    av = caps.method_availability(c, merchant, branch, "PAYMENT_LINK")
    if not av["available"]:
        _raise_unavailable(av)
    if body["currency"] != merchant.currency:
        raise Validation("Wrong currency")
    from apps.risk.services import limits_for

    lim = limits_for(merchant)
    if body["amount"] < Decimal(lim["minAmount"]) or body["amount"] > Decimal(lim["maxAmount"]):
        raise ApiError("LIMIT_EXCEEDED", status=422, details={"minAmount": lim["minAmount"], "maxAmount": lim["maxAmount"]})
    with transaction.atomic():
        lk = PaymentLink.objects.create(
            slug=refs.code(10),
            merchant=merchant,
            branch=branch,
            amount=body["amount"],
            currency=body["currency"],
            description=body["description"],
            customer_name=body.get("customerName"),
            customer_phone_masked=phones.mask(body.get("customerPhone")),
            allowed_methods=["MOBILE_MONEY"],
            sandbox=av["sandbox"],
            expires_at=timezone.now() + timedelta(hours=body["expiresInHours"]),
            created_by=c.employee,
        )
        idempotency.remember(merchant, "links", key, body, lk.id)
    audit.by_staff(c, request, "link.created", obj=lk, activity="LINK_CREATED", detail=lk.description, branch=branch)
    return lk, False


def pay_link(slug: str, provider_id: str, phone: str) -> Payment:
    """Customer-facing: start a mobile money payment for an active link (hosted pay page)."""
    lk = PaymentLink.objects.select_related("merchant", "branch", "created_by").filter(slug=slug).first()
    if lk is None:
        raise NotFound()
    now = timezone.now()
    if lk.status == PaymentLink.Status.ACTIVE and lk.expires_at <= now:
        PaymentLink.objects.filter(pk=lk.pk).update(status=PaymentLink.Status.EXPIRED)
        lk.status = PaymentLink.Status.EXPIRED
    if lk.status != PaymentLink.Status.ACTIVE:
        raise ApiError("LINK_INACTIVE", "This payment link is no longer active.", status=409)
    if lk.payments.filter(status__in=[S.PENDING, S.AWAITING_AUTHORIZATION, S.PROCESSING, S.UNKNOWN, S.RECONCILING]).exists():
        raise Conflict("A payment for this link is already in progress. Check your phone.")
    merchant = lk.merchant
    if merchant.status not in Merchant.LIVE_STATUSES:
        raise ApiError("METHOD_UNAVAILABLE", status=409)
    provider = Provider.objects.filter(id=provider_id, country=merchant.country).first()
    if provider is None or "PAYMENT_LINK" not in provider.methods:
        raise ApiError("METHOD_UNAVAILABLE", status=409)
    if not phones.is_mobile(phone, merchant.country_id):
        raise ApiError("INVALID_PHONE", status=422)
    try:
        resolved = resolve(merchant, provider, "mobile_money", lk.branch)
    except Unavailable as u:
        raise ApiError("METHOD_UNAVAILABLE", u.note, status=409)
    check_payment(merchant, lk.amount, customer_phone=phone)
    p = _persist(
        None,
        merchant,
        lk.branch,
        "PAYMENT_LINK",
        provider,
        resolved,
        lk.amount,
        lk.currency,
        lk.description,
        None,
        None,
        phone=phone,
        link=lk,
        cashier=lk.created_by,
        device=None,
    )
    _start_mobile_money(p, resolved.adapter, phone)
    p.refresh_from_db()
    return p
