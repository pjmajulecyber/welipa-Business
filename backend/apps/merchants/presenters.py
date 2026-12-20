from common.timeutil import iso

from .models import Branch, KybDocument, Merchant

S = Merchant.Status


def kyb_status(m: Merchant) -> str:
    """Internal lifecycle → the app's simpler kybStatus."""
    if m.status in (S.SUSPENDED, S.CLOSED):
        return "SUSPENDED"
    if m.status in (S.APPROVED, S.ACTIVE):
        return "RESTRICTED" if m.restricted else "VERIFIED"
    if m.status == S.UNDER_REVIEW:
        return "UNDER_REVIEW"
    return "UNVERIFIED"  # REGISTERED, PENDING_VERIFICATION, REJECTED (with kybNote)


def merchant(m: Merchant) -> dict:
    return {
        "id": str(m.id),
        "merchantCode": m.merchant_code,
        "legalName": m.legal_name,
        "tradingName": m.trading_name,
        "registrationNumber": m.registration_number,
        "taxId": m.tax_id,
        "category": m.category,
        "country": m.country_id,
        "currency": m.currency,
        "timeZone": m.time_zone,
        "address": m.address,
        "city": m.city,
        "contactPhone": m.contact_phone,
        "contactEmail": m.contact_email,
        "ownerName": m.owner_name,
        "kybStatus": kyb_status(m),
        "kybNote": m.status_note,
        "status": m.status,
        "createdAt": iso(m.created_at),
    }


def kyb(m: Merchant) -> dict:
    from apps.markets.services import required_documents

    docs = {d.type: d for d in m.kyb_documents.all()}
    required = required_documents(m.country, m.category)
    types = required + [t for t in docs if t not in required]
    return {
        "status": kyb_status(m),
        "documents": [
            {
                "type": t,
                "status": docs[t].status if t in docs else KybDocument.Status.MISSING,
                "note": docs[t].note if t in docs else None,
                "submittedAt": iso(docs[t].submitted_at) if t in docs else None,
                "required": t in required,
            }
            for t in types
        ],
        "requests": [
            {"id": str(r.id), "message": r.message, "createdAt": iso(r.created_at), "answered": r.answered_at is not None}
            for r in m.kyb_requests.order_by("-created_at")
        ],
        "submittedAt": iso(m.submitted_at),
        "reviewedAt": iso(m.reviewed_at),
    }


def branch(b: Branch) -> dict:
    return {
        "id": str(b.id),
        "name": b.name,
        "code": b.code,
        "address": b.address,
        "city": b.city,
        "country": b.country,
        "currency": b.currency,
        "phone": b.phone,
        "managerId": str(b.manager_id) if b.manager_id else None,
        "status": "ACTIVE" if b.status == Branch.Status.ACTIVE else "INACTIVE",
        "enabledMethods": list(b.enabled_methods),
        "tillLabel": b.till_label,
        "createdAt": iso(b.created_at),
    }
