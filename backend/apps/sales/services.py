from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone

from common import refs
from common.money import ZERO, fmt, quantize

from .models import Receipt, Sale, SaleItem


def _receipt_number(p) -> str:
    prefix = "DEMO-RCT" if p.sandbox else "RCT"
    return f"{prefix}-{p.merchant.merchant_code[-6:]}-{refs.code(8)}"


def issue_receipt(p) -> Receipt | None:
    """Only for a verified SUCCESSFUL payment, exactly once."""
    from apps.payments.models import Payment

    if p.status != Payment.Status.SUCCESSFUL or not p.verified:
        return None
    existing = Receipt.objects.filter(payment=p).first()
    if existing:
        return existing
    try:
        with transaction.atomic():
            return Receipt.objects.create(
                number=_receipt_number(p),
                merchant=p.merchant,
                branch=p.branch,
                cashier=p.cashier,
                payment=p,
                sale=p.sale,
                method=p.method,
                provider_name=p.provider.label if p.provider_id else None,
                provider_reference=p.provider_reference or p.acquirer_reference,
                amount=p.amount,
                customer_fees=ZERO,
                total=p.amount,
                currency=p.currency,
                sandbox=p.sandbox,
                issued_at=p.verified_at or timezone.now(),
            )
    except IntegrityError:
        return Receipt.objects.get(payment=p)


def complete_sale_for(p):
    if not p.sale_id:
        return
    Sale.objects.filter(pk=p.sale_id, status=Sale.Status.OPEN, total=p.amount).update(
        status=Sale.Status.COMPLETED, completed_at=p.completed_at
    )


def refund_sale_for(p):
    if not p.sale_id:
        return
    status = Sale.Status.REFUNDED if p.refunded_amount >= p.amount else Sale.Status.PARTIALLY_REFUNDED
    Sale.objects.filter(pk=p.sale_id).update(status=status)


@transaction.atomic
def create_sale(c, branch, items: list[dict], discount: Decimal, tax: Decimal, note: str | None) -> Sale:
    cur = c.merchant.currency
    lines = []
    subtotal = ZERO
    for it in items:
        line = quantize(it["unitPrice"] * it["quantity"], cur)
        subtotal += line
        lines.append((it, line))
    total = subtotal - discount + tax
    if total <= 0:
        from common.exceptions import Validation

        raise Validation("The sale total must be more than zero.")
    s = Sale.objects.create(
        reference=refs.reference("SALE", c.merchant.time_zone),
        merchant=c.merchant,
        branch=branch,
        cashier=c.employee,
        currency=cur,
        subtotal=subtotal,
        discount=discount,
        tax=tax,
        total=total,
        note=note,
    )
    SaleItem.objects.bulk_create(
        [SaleItem(sale=s, name=it["name"], quantity=it["quantity"], unit_price=it["unitPrice"], line_total=line) for it, line in lines]
    )
    return s


def present_sale(s: Sale) -> dict:
    from common.timeutil import iso

    return {
        "id": str(s.id),
        "reference": s.reference,
        "branchId": str(s.branch_id),
        "cashierId": str(s.cashier_id),
        "currency": s.currency,
        "items": [
            {"name": i.name, "quantity": str(i.quantity.normalize()), "unitPrice": fmt(i.unit_price), "lineTotal": fmt(i.line_total)}
            for i in s.items.all()
        ],
        "subtotal": fmt(s.subtotal),
        "discount": fmt(s.discount),
        "tax": fmt(s.tax),
        "total": fmt(s.total),
        "note": s.note,
        "status": s.status,
        "paymentIds": [str(i) for i in s.payments.values_list("id", flat=True)],
        "createdAt": iso(s.created_at),
        "completedAt": iso(s.completed_at),
    }


def present_receipt(r: Receipt) -> dict:
    from common.timeutil import iso

    p = r.payment
    m = r.merchant
    return {
        "id": str(r.id),
        "number": r.number,
        "kind": "PAYMENT_RECEIPT",
        "merchant": {
            "id": str(m.id),
            "merchantCode": m.merchant_code,
            "tradingName": m.trading_name,
            "legalName": m.legal_name,
            "taxId": m.tax_id,
            "address": m.address,
            "city": m.city,
        },
        "branch": {"id": str(r.branch_id), "name": r.branch.name, "code": r.branch.code},
        "cashier": {"id": str(r.cashier_id), "name": r.cashier.full_name},
        "paymentId": str(p.id),
        "paymentReference": p.reference,
        "saleId": str(r.sale_id) if r.sale_id else None,
        "method": r.method,
        "provider": r.provider_name,
        "providerReference": r.provider_reference,
        "cardScheme": p.card_scheme,
        "cardLast4": p.card_last4,
        "authCode": p.acquirer_reference,
        "customerPhoneMasked": p.customer_phone_masked,
        "amount": fmt(r.amount),
        "fees": fmt(r.customer_fees),
        "total": fmt(r.total),
        "currency": r.currency,
        "refundedAmount": fmt(p.refunded_amount),
        "status": "PAID" if p.refunded_amount == 0 else ("REFUNDED" if p.refunded_amount >= p.amount else "PARTIALLY_REFUNDED"),
        "issuedAt": iso(r.issued_at),
        "timeZone": m.time_zone,
        "sandbox": r.sandbox,
    }


def receipt_pdf(r: Receipt) -> bytes:
    from zoneinfo import ZoneInfo

    from common.pdf import render

    d = present_receipt(r)
    when = r.issued_at.astimezone(ZoneInfo(r.merchant.time_zone)).strftime("%d %b %Y %H:%M")
    lines = []
    if r.sandbox:
        lines += [("DEMO - SIMULATED PAYMENT", 9, True), ("No money moved", 8, False)]
    lines += [
        (d["merchant"]["tradingName"], 12, True),
        (f"{d['branch']['name']} - {d['merchant']['city']}", 8, False),
        ("PAYMENT RECEIPT", 10, True),
        (f"Receipt {d['number']}", 8, False),
        (when, 8, False),
        ("", 6, False),
        (f"Amount: {d['currency']} {d['total']}", 11, True),
        (f"Method: {d['method'].replace('_', ' ').title()}", 8, False),
    ]
    if d["provider"]:
        lines.append((f"Provider: {d['provider']}", 8, False))
    if d["providerReference"]:
        lines.append((f"Ref: {d['providerReference']}", 8, False))
    if d["cardLast4"]:
        lines.append((f"Card: {d['cardScheme'] or ''} **** {d['cardLast4']}", 8, False))
    lines += [
        (f"Payment: {d['paymentReference']}", 8, False),
        (f"Cashier: {d['cashier']['name']}", 8, False),
        (f"Status: {d['status'].replace('_', ' ')}", 8, True),
        ("", 6, False),
        ("Thank you", 8, False),
    ]
    return render(lines)
