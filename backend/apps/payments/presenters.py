from common.money import fmt
from common.timeutil import iso

from .models import Payment, PaymentLink, Refund

S = Payment.Status

# Internal lifecycle → the app's statuses. Anything unresolved reads as PENDING ("Checking").
WIRE = {
    S.CREATED: "INITIATED",
    S.PENDING: "PROCESSING",
    S.AWAITING_AUTHORIZATION: "AWAITING_CONFIRMATION",
    S.PROCESSING: "PROCESSING",
    S.UNKNOWN: "PENDING",
    S.RECONCILING: "PENDING",
    S.REVERSAL_PENDING: "PENDING",
    S.FAILED: "FAILED",
    S.CANCELLED: "CANCELLED",
    S.EXPIRED: "EXPIRED",
    S.REVERSED: "REVERSED",
}


def wire_status(p: Payment) -> str:
    if p.status == S.SUCCESSFUL:
        if p.refunded_amount >= p.amount:
            return "REFUNDED"
        if p.refunded_amount > 0:
            return "PARTIALLY_REFUNDED"
        return "SUCCESSFUL"
    return WIRE[p.status]


def refund(r: Refund) -> dict:
    return {
        "id": str(r.id),
        "paymentId": str(r.payment_id),
        "amount": fmt(r.amount),
        "currency": r.currency,
        "reason": r.reason,
        "status": r.status,
        "requestedBy": str(r.requested_by_id),
        "providerReference": r.provider_reference,
        "createdAt": iso(r.created_at),
        "completedAt": iso(r.completed_at),
    }


def payment(p: Payment) -> dict:
    confirmed = p.verified
    return {
        "id": str(p.id),
        "reference": p.reference,
        "method": p.method,
        "provider": {"id": p.provider_id, "name": p.provider.label} if p.provider_id else None,
        "amount": fmt(p.amount),
        "currency": p.currency,
        # Fees and net are shown once the provider/acquirer confirmed (quoted at creation, never changed).
        "fee": fmt(p.fee) if confirmed else None,
        "net": fmt(p.net) if confirmed else None,
        "status": wire_status(p),
        "internalStatus": p.status,
        "settlementStatus": p.settlement_status,
        "settlementId": str(p.settlement_id) if p.settlement_id else None,
        "branchId": str(p.branch_id),
        "cashierId": str(p.cashier_id),
        "deviceId": str(p.device_id) if p.device_id else None,
        "saleId": str(p.sale_id) if p.sale_id else None,
        "description": p.description,
        "customer": {
            "name": p.customer_name,
            "phoneMasked": p.customer_phone_masked,
            "cardScheme": p.card_scheme,
            "cardLast4": p.card_last4,
        },
        "providerReference": p.provider_reference,
        "acquirerReference": p.acquirer_reference,
        "verification": {"verified": p.verified, "verifiedAt": iso(p.verified_at), "source": p.verification_source},
        "failureCode": p.failure_code,
        "failureReason": p.failure_reason,
        "qr": {"payload": p.qr_payload, "scheme": p.qr_scheme} if p.qr_payload else None,
        "softposSession": p.softpos_session if p.status == S.CREATED else None,
        "linkId": str(p.link_id) if p.link_id else None,
        "refundedAmount": fmt(p.refunded_amount),
        "refunds": [refund(r) for r in p.refunds.all().order_by("created_at")],
        "timeline": [{"status": e.status, "at": iso(e.at), "source": e.source, "note": e.note} for e in p.events.all()],
        "receiptId": str(p.receipt.id) if hasattr(p, "receipt") else None,
        "expiresAt": iso(p.expires_at),
        "createdAt": iso(p.created_at),
        "updatedAt": iso(p.updated_at),
        "sandbox": p.sandbox,
    }


def link(lk: PaymentLink) -> dict:
    from django.conf import settings

    return {
        "id": str(lk.id),
        "url": f"{settings.PAYMENT_LINK_BASE_URL.rstrip('/')}/l/{lk.slug}",
        "amount": fmt(lk.amount),
        "currency": lk.currency,
        "description": lk.description,
        "branchId": str(lk.branch_id),
        "customerName": lk.customer_name,
        "customerPhoneMasked": lk.customer_phone_masked,
        "status": lk.status,
        "expiresAt": iso(lk.expires_at),
        "createdAt": iso(lk.created_at),
        "createdBy": str(lk.created_by_id),
        "paidAt": iso(lk.paid_at),
        "paymentIds": [str(i) for i in lk.payments.values_list("id", flat=True)],
        "allowedMethods": list(lk.allowed_methods),
        "sandbox": lk.sandbox,
    }
