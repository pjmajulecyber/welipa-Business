from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.audit import services as audit
from common import refs
from common.exceptions import Conflict, Validation

from .models import Branch, KybDocument, Merchant, MerchantStatusEvent

S = Merchant.Status

# Allowed status changes. Everything else is refused.
TRANSITIONS = {
    S.REGISTERED: {S.PENDING_VERIFICATION, S.UNDER_REVIEW, S.CLOSED},
    S.PENDING_VERIFICATION: {S.UNDER_REVIEW, S.CLOSED},
    S.UNDER_REVIEW: {S.APPROVED, S.REJECTED, S.PENDING_VERIFICATION, S.CLOSED},
    S.REJECTED: {S.PENDING_VERIFICATION, S.UNDER_REVIEW, S.CLOSED},
    S.APPROVED: {S.ACTIVE, S.SUSPENDED, S.CLOSED},
    S.ACTIVE: {S.SUSPENDED, S.CLOSED},
    S.SUSPENDED: {S.APPROVED, S.ACTIVE, S.CLOSED},
    S.CLOSED: set(),
}


def transition(m: Merchant, to: str, *, actor=None, reason: str = "", request=None) -> Merchant:
    if to == m.status:
        return m
    if to not in TRANSITIONS.get(m.status, set()):
        raise Conflict(f"A {m.status.lower()} business cannot become {to.lower()}.")
    if to == S.APPROVED and m.status == S.UNDER_REVIEW:
        blockers = approval_blockers(m)
        if blockers:
            raise Conflict("Approval requirements are not met.", {"blockers": blockers})
    old = m.status
    m.status = to
    now = timezone.now()
    if to in (S.APPROVED, S.REJECTED):
        m.reviewed_at = now
    if to == S.UNDER_REVIEW:
        m.submitted_at = now
    m.status_note = reason or (None if to in (S.APPROVED, S.ACTIVE, S.UNDER_REVIEW) else m.status_note)
    m.save()
    MerchantStatusEvent.objects.create(merchant=m, from_status=old, to_status=to, restricted=m.restricted, reason=reason, actor=actor)
    audit.record(
        f"merchant.status.{to.lower()}",
        request=request,
        actor_type="ADMIN" if actor and actor.is_staff else "MERCHANT_USER" if actor else "SYSTEM",
        user=actor,
        merchant=m,
        obj=m,
        data={"from": old, "to": to, "reason": reason},
    )
    return m


def approval_blockers(m: Merchant) -> list[str]:
    """What still stands between this merchant and approval (country + category rules)."""
    from apps.markets.services import required_documents

    out = []
    docs = {d.type: d.status for d in m.kyb_documents.all()}
    for t in required_documents(m.country, m.category):
        if docs.get(t) != KybDocument.Status.ACCEPTED:
            out.append(f"DOCUMENT_NOT_ACCEPTED:{t}")
    if getattr(settings, "REQUIRE_BENEFICIAL_OWNERS", False) and not m.beneficial_owners.exists():
        out.append("BENEFICIAL_OWNERS_MISSING")
    from apps.risk.services import screening_blockers

    out += screening_blockers(m)
    return out


def can_collect_live(m: Merchant) -> bool:
    return m.status in Merchant.LIVE_STATUSES


@transaction.atomic
def create_merchant(owner_employee, data: dict, request=None) -> Merchant:
    from apps.accounts.models import Device
    from apps.markets.models import Country

    country = Country.objects.select_related("currency").filter(code=data["country"]).first()
    if country is None or not country.enabled:
        raise Validation("Welipa Business is not available in this country yet.", {"fields": {"country": ["Not available yet."]}})
    user = owner_employee.user
    user.first_name = data["ownerFirstName"]
    user.last_name = data["ownerLastName"]
    user.save(update_fields=["first_name", "last_name"])
    m = Merchant.objects.create(
        merchant_code=_merchant_code(),
        legal_name=data["legalName"],
        trading_name=data["tradingName"],
        category=data["category"],
        country=country,
        currency=country.currency_id,
        time_zone=country.time_zone,
        address=data["address"],
        city=data["city"],
        contact_phone=user.phone,
        owner=user,
        owner_name=f"{data['ownerFirstName']} {data['ownerLastName']}",
    )
    MerchantStatusEvent.objects.create(merchant=m, from_status="", to_status=m.status, actor=user, reason="Registered")
    owner_employee.merchant = m
    owner_employee.save(update_fields=["merchant"])
    b = create_branch(
        m,
        {
            "name": "Main branch",
            "address": data["address"],
            "city": data["city"],
            "phone": None,
            "enabledMethods": list(Branch.METHODS),
            "status": "ACTIVE",
        },
    )
    Device.objects.filter(assigned_user=user, merchant__isnull=True).update(merchant=m, branch=b)
    from apps.risk.models import RiskProfile

    RiskProfile.objects.get_or_create(merchant=m, defaults={"daily_limit": country.daily_limit})
    audit.record("merchant.created", request=request, actor_type="MERCHANT_USER", user=user, employee=owner_employee, merchant=m, obj=m)
    return m


def _merchant_code() -> str:
    for _ in range(10):
        c = f"WBM-{refs.code(6)}"
        if not Merchant.objects.filter(merchant_code=c).exists():
            return c
    raise RuntimeError("Could not allocate a merchant code")


def create_branch(m: Merchant, data: dict, manager=None) -> Branch:
    n = Branch.objects.filter(merchant=m).count() + 1
    code = f"B{n:03d}"
    while Branch.objects.filter(merchant=m, code=code).exists():
        n += 1
        code = f"B{n:03d}"
    return Branch.objects.create(
        merchant=m,
        code=code,
        name=data["name"],
        address=data["address"],
        city=data["city"],
        country=m.country_id,
        currency=m.currency,
        phone=data.get("phone"),
        manager=manager,
        status=data.get("status", "ACTIVE"),
        enabled_methods=_methods(data.get("enabledMethods", [])),
    )


def _methods(values) -> list[str]:
    return [v for v in Branch.METHODS if v in set(values or [])]


def dev_auto_approve(m: Merchant) -> None:
    """Development only (prod.py forces the delay to 0): approve a submitted business after N seconds."""
    secs = settings.DEV_AUTO_APPROVE_KYB_SECONDS
    if not secs or settings.WELIPA_ENV != "development" or m.status != S.UNDER_REVIEW or not m.submitted_at:
        return
    if m.submitted_at + timedelta(seconds=secs) > timezone.now():
        return
    with transaction.atomic():
        m.kyb_documents.filter(status=KybDocument.Status.SUBMITTED).update(status=KybDocument.Status.ACCEPTED, reviewed_at=timezone.now())
        transition(m, S.APPROVED, reason="")
    from apps.notifications.services import notify_owner

    notify_owner(m, "VERIFICATION", "Business verified", "You can now accept payments with Welipa Business.", ("kyb", "kyb"))
