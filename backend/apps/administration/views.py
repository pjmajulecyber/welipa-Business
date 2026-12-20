"""
WELIPA internal administration API (/api/v1/admin/...). Staff only, password + TOTP MFA on
every sign-in, short sessions, role-based permissions, and every write is audited.
"""

import csv
import io
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.accounts import tokens
from apps.accounts.models import Session, User
from apps.audit import services as audit
from apps.audit.models import AuditLog
from apps.disputes.models import Dispute, DisputeNote
from apps.disputes.views import present as present_dispute
from apps.fees.models import FeeRule
from apps.ledger import services as ledger
from apps.ledger.models import Journal, LedgerAccount
from apps.merchants import presenters as mp
from apps.merchants import services as merchant_services
from apps.merchants.models import BeneficialOwner, KybDocument, KybRequest, Merchant
from apps.payments import engine
from apps.payments.models import Payment, ProviderEvent, Refund
from apps.payments.presenters import payment as present_payment
from apps.providers.models import MerchantProviderConfig, Provider
from apps.reconciliation import services as recon
from apps.reconciliation.models import ReconException
from apps.risk.models import FraudAlert, RiskProfile, SanctionsScreening
from apps.settlements import services as settlement_services
from apps.settlements.models import Settlement, SettlementAccount
from common import refs, totp
from common.api import Api, DecimalString, validate
from common.crypto import hash_secret, token
from common.exceptions import ApiError, Conflict, Forbidden, NotFound, Validation
from common.money import fmt, parse_amount
from common.throttling import OtpThrottle
from common.timeutil import iso

from .models import ADMIN_ROLES, AdminChallenge, AdminProfile, SecurityIncident


class AdminCtx:
    def __init__(self, user, profile, session):
        self.user, self.profile, self.session = user, profile, session

    @property
    def name(self):
        return f"WELIPA · {self.user.first_name or self.user.phone}"


def admin(request, perm: str | None = "VIEW_DASHBOARD") -> AdminCtx:
    s = request.auth
    if not isinstance(s, Session) or not s.is_admin or not s.mfa_verified or not request.user.is_staff:
        raise ApiError("UNAUTHORIZED", status=401)
    profile = AdminProfile.objects.filter(user=request.user, active=True).first()
    if profile is None:
        raise Forbidden()
    if perm and perm not in profile.permissions:
        raise Forbidden()
    return AdminCtx(request.user, profile, s)


def log(a: AdminCtx, request, action, *, merchant=None, obj=None, data=None):
    return audit.record(action, request=request, actor_type="ADMIN", user=a.user, merchant=merchant, obj=obj, data=data)


def _merchant(mid) -> Merchant:
    m = Merchant.objects.filter(id=mid).first()
    if m is None:
        raise NotFound()
    return m


# ---------------------------------------------------------------- auth


class LoginIn(serializers.Serializer):
    phone = serializers.CharField(max_length=16)
    password = serializers.CharField(max_length=200)


class AdminLoginView(Api):
    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [OtpThrottle]

    def post(self, request):
        body = validate(LoginIn, request.data)
        u = User.objects.filter(phone=body["phone"], is_staff=True, is_active=True).first()
        if (
            u is None
            or not u.check_password(body["password"])
            or not u.mfa_secret
            or not AdminProfile.objects.filter(user=u, active=True).exists()
        ):
            audit.record("admin.login_failed", request=request, actor_type="ADMIN", data={"phone": body["phone"][-4:]})
            raise ApiError("UNAUTHORIZED", "Wrong credentials.", status=401)
        ch = AdminChallenge.objects.create(user=u, expires_at=timezone.now() + timedelta(minutes=3))
        return Response({"challengeId": str(ch.id), "mfa": "TOTP", "expiresAt": iso(ch.expires_at)})


class MfaIn(serializers.Serializer):
    challengeId = serializers.UUIDField()
    code = serializers.RegexField(r"^\d{6}$")


class AdminMfaView(Api):
    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [OtpThrottle]

    def post(self, request):
        body = validate(MfaIn, request.data)
        # Failed attempts (and their audit entries) commit before the error is raised.
        ok = False
        with transaction.atomic():
            ch = AdminChallenge.objects.select_for_update(of=("self",)).filter(id=body["challengeId"]).select_related("user").first()
            if ch is not None and not ch.used_at and ch.expires_at >= timezone.now() and ch.attempts < 5:
                ch.attempts += 1
                if totp.verify(ch.user.mfa_secret, body["code"]):
                    ch.used_at = timezone.now()
                    ok = True
                    ch.save(update_fields=["attempts", "used_at"])
                    s = tokens.start_session(ch.user, is_admin=True, mfa_verified=True, ip=audit.client_ip(request))
                    audit.record("admin.signed_in", request=request, actor_type="ADMIN", user=ch.user)
                else:
                    ch.save(update_fields=["attempts"])
                    audit.record("admin.mfa_failed", request=request, actor_type="ADMIN", user=ch.user)
        if not ok:
            raise ApiError("INVALID_OTP", status=400)
        return Response({"tokens": tokens.issue(s), "roles": AdminProfile.objects.get(user=ch.user).roles})


class AdminLogoutView(Api):
    def post(self, request):
        a = admin(request, None)
        a.session.revoke("logout")
        return Response({})


# ---------------------------------------------------------------- dashboard


class DashboardView(Api):
    def get(self, request):
        admin(request)
        since = timezone.now() - timedelta(days=1)
        pays = Payment.objects.filter(created_at__gte=since, sandbox=False)
        return Response(
            {
                "merchants": {s: n for s, n in Merchant.objects.values_list("status").annotate(n=Count("id"))},
                "awaitingReview": Merchant.objects.filter(status=Merchant.Status.UNDER_REVIEW).count(),
                "last24h": {
                    "payments": pays.count(),
                    "successful": pays.filter(status="SUCCESSFUL").count(),
                    "gross": fmt(pays.filter(status="SUCCESSFUL").aggregate(s=Sum("amount"))["s"] or 0),
                    "unresolved": pays.filter(status__in=Payment.UNRESOLVED).count(),
                },
                "openExceptions": ReconException.objects.exclude(status="RESOLVED").count(),
                "openFraudAlerts": FraudAlert.objects.filter(status="OPEN").count(),
                "openDisputes": Dispute.objects.exclude(status__in=["WON", "LOST", "CLOSED"]).count(),
                "pendingRefunds": Refund.objects.filter(status="REQUESTED", sandbox=False).count(),
                "providers": [
                    {
                        "id": p.id,
                        "status": p.status,
                        "health": p.health,
                        "productionApproved": p.production_approved,
                        "lastCallbackAt": iso(p.last_callback_at),
                    }
                    for p in Provider.objects.filter(country__enabled=True).exclude(category="CARD_SCHEME")
                ],
            }
        )


# ---------------------------------------------------------------- merchants (KYC)


def merchant_detail(m: Merchant) -> dict:
    d = mp.merchant(m)
    d["kyb"] = mp.kyb(m)
    d["restricted"] = m.restricted
    d["approvalBlockers"] = merchant_services.approval_blockers(m) if m.status == Merchant.Status.UNDER_REVIEW else []
    d["beneficialOwners"] = [
        {
            "id": str(b.id),
            "fullName": b.full_name,
            "nationality": b.nationality,
            "ownershipPercent": str(b.ownership_percent),
            "isPep": b.is_pep,
            "idNumberSet": bool(b.id_number),
        }
        for b in m.beneficial_owners.all()
    ]
    d["screenings"] = [
        {"subjectType": s.subject_type, "subjectName": s.subject_name, "result": s.result, "source": s.source, "at": iso(s.screened_at)}
        for s in m.screenings.order_by("-screened_at")[:20]
    ]
    d["statusHistory"] = [{"from": e.from_status, "to": e.to_status, "reason": e.reason, "at": iso(e.at)} for e in m.status_events.all()]
    rp = RiskProfile.objects.filter(merchant=m).first()
    d["risk"] = (
        {"level": rp.level, "score": rp.score, "dailyLimit": fmt(rp.daily_limit), "perPaymentMax": fmt(rp.per_payment_max)} if rp else None
    )
    d["providerConfigs"] = [c.masked() for c in m.provider_configs.all()]
    return d


class MerchantsView(Api):
    def get(self, request):
        admin(request, "MANAGE_MERCHANTS")
        qs = Merchant.objects.select_related("country").order_by("-created_at")
        if st := request.query_params.get("status"):
            qs = qs.filter(status=st)
        if q := request.query_params.get("q"):
            qs = qs.filter(
                Q(trading_name__icontains=q) | Q(legal_name__icontains=q) | Q(merchant_code__iexact=q) | Q(registration_number__iexact=q)
            )
        return Response([mp.merchant(m) | {"restricted": m.restricted} for m in qs[:200]])


class MerchantView(Api):
    def get(self, request, mid):
        admin(request, "MANAGE_MERCHANTS")
        return Response(merchant_detail(_merchant(mid)))


class DocReviewIn(serializers.Serializer):
    decision = serializers.ChoiceField(["ACCEPT", "REJECT"])
    note = serializers.CharField(max_length=300, required=False, allow_blank=True)


class DocumentReviewView(Api):
    def post(self, request, mid, doc_type):
        a = admin(request, "MANAGE_MERCHANTS")
        m = _merchant(mid)
        d = KybDocument.objects.filter(merchant=m, type=doc_type).first()
        if d is None or d.status not in (KybDocument.Status.SUBMITTED, KybDocument.Status.ACCEPTED):
            raise Conflict("Nothing to review for this document.")
        body = validate(DocReviewIn, request.data)
        if body["decision"] == "REJECT" and not body.get("note"):
            raise Validation("Give the merchant a reason.")
        d.status = KybDocument.Status.ACCEPTED if body["decision"] == "ACCEPT" else KybDocument.Status.REJECTED
        d.note = body.get("note") or None
        d.reviewed_at, d.reviewed_by = timezone.now(), a.user
        d.save()
        log(a, request, f"kyb.document_{body['decision'].lower()}", merchant=m, obj=d, data={"type": doc_type})
        return Response(merchant_detail(m))


class StatusIn(serializers.Serializer):
    action = serializers.ChoiceField(["approve", "reject", "request_changes", "suspend", "reactivate", "close", "restrict", "unrestrict"])
    reason = serializers.CharField(max_length=300, required=False, allow_blank=True)


class MerchantStatusView(Api):
    @transaction.atomic
    def post(self, request, mid):
        a = admin(request, "MANAGE_MERCHANTS")
        m = Merchant.objects.select_for_update().filter(id=mid).first()
        if m is None:
            raise NotFound()
        body = validate(StatusIn, request.data)
        act, reason = body["action"], body.get("reason", "")
        S = Merchant.Status
        if act in ("reject", "suspend", "close", "restrict", "request_changes") and not reason:
            raise Validation("A reason is required.")
        if act == "approve":
            merchant_services.transition(m, S.APPROVED, actor=a.user, reason="", request=request)
        elif act == "reject":
            merchant_services.transition(m, S.REJECTED, actor=a.user, reason=reason, request=request)
        elif act == "request_changes":
            merchant_services.transition(m, S.PENDING_VERIFICATION, actor=a.user, reason=reason, request=request)
        elif act == "suspend":
            merchant_services.transition(m, S.SUSPENDED, actor=a.user, reason=reason, request=request)
            for e in m.employees.exclude(status="REMOVED"):
                tokens.revoke_user_sessions(e.user, "merchant_suspended")
        elif act == "reactivate":
            prev = m.status_events.filter(to_status=S.SUSPENDED).order_by("-at").first()
            merchant_services.transition(
                m,
                prev.from_status if prev and prev.from_status in (S.APPROVED, S.ACTIVE) else S.APPROVED,
                actor=a.user,
                reason=reason,
                request=request,
            )
        elif act == "close":
            merchant_services.transition(m, S.CLOSED, actor=a.user, reason=reason, request=request)
        elif act in ("restrict", "unrestrict"):
            m.restricted = act == "restrict"
            m.status_note = reason or None
            m.save()
            from apps.merchants.models import MerchantStatusEvent

            MerchantStatusEvent.objects.create(
                merchant=m, from_status=m.status, to_status=m.status, restricted=m.restricted, reason=reason or act, actor=a.user
            )
            log(a, request, f"merchant.{act}", merchant=m, obj=m, data={"reason": reason})
        from apps.notifications.services import notify_owner

        titles = {
            "approve": "Business verified",
            "reject": "Verification not approved",
            "request_changes": "More information needed",
            "suspend": "Account suspended",
            "reactivate": "Account reactivated",
            "close": "Account closed",
            "restrict": "Some payment methods restricted",
            "unrestrict": "Restrictions lifted",
        }
        notify_owner(m, "VERIFICATION", titles[act], reason or "Open Welipa Business for details.", ("kyb", "kyb"))
        return Response(merchant_detail(m))


class KybRequestIn(serializers.Serializer):
    message = serializers.CharField(min_length=5, max_length=500)


class KybRequestView(Api):
    def post(self, request, mid):
        a = admin(request, "MANAGE_MERCHANTS")
        m = _merchant(mid)
        body = validate(KybRequestIn, request.data)
        r = KybRequest.objects.create(merchant=m, message=body["message"], created_by=a.user)
        from apps.notifications.services import notify_owner

        notify_owner(m, "VERIFICATION", "Information requested", body["message"], ("kyb", "kyb"))
        log(a, request, "kyb.request_created", merchant=m, obj=r)
        return Response(merchant_detail(m), status=201)


class ScreeningIn(serializers.Serializer):
    subjectType = serializers.ChoiceField(["MERCHANT", "OWNER", "BENEFICIAL_OWNER"])
    subjectName = serializers.CharField(max_length=160)
    result = serializers.ChoiceField(SanctionsScreening.Result.values)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True)


class ScreeningView(Api):
    def post(self, request, mid):
        a = admin(request, "MANAGE_MERCHANTS")
        m = _merchant(mid)
        body = validate(ScreeningIn, request.data)
        s = SanctionsScreening.objects.create(
            merchant=m,
            subject_type=body["subjectType"],
            subject_name=body["subjectName"],
            result=body["result"],
            note=body.get("note", ""),
            screened_by=a.user,
        )
        log(a, request, "risk.screening_recorded", merchant=m, obj=s, data={"result": s.result, "subject": s.subject_type})
        return Response(merchant_detail(m), status=201)


class OwnerIn(serializers.Serializer):
    fullName = serializers.CharField(max_length=160)
    idNumber = serializers.CharField(max_length=40, required=False, allow_blank=True)
    nationality = serializers.CharField(max_length=2, required=False, allow_blank=True)
    ownershipPercent = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=Decimal("0.01"), max_value=Decimal("100"))
    isPep = serializers.BooleanField(default=False)


class BeneficialOwnersView(Api):
    def post(self, request, mid):
        a = admin(request, "MANAGE_MERCHANTS")
        m = _merchant(mid)
        body = validate(OwnerIn, request.data)
        total = m.beneficial_owners.aggregate(s=Sum("ownership_percent"))["s"] or 0
        if total + body["ownershipPercent"] > 100:
            raise Validation("Ownership would exceed 100%.")
        b = BeneficialOwner.objects.create(
            merchant=m,
            full_name=body["fullName"],
            id_number=body.get("idNumber") or None,
            nationality=body.get("nationality", ""),
            ownership_percent=body["ownershipPercent"],
            is_pep=body["isPep"],
        )
        log(a, request, "merchant.beneficial_owner_added", merchant=m, obj=b)
        return Response(merchant_detail(m), status=201)


class LimitsIn(serializers.Serializer):
    dailyLimit = DecimalString(max_length=24, required=False)
    perPaymentMax = DecimalString(max_length=24, required=False, allow_null=True)
    level = serializers.ChoiceField(RiskProfile.Level.values, required=False)


class MerchantLimitsView(Api):
    def patch(self, request, mid):
        a = admin(request, "MANAGE_MERCHANTS")
        m = _merchant(mid)
        body = validate(LimitsIn, request.data)
        rp, _ = RiskProfile.objects.get_or_create(merchant=m, defaults={"daily_limit": m.country.daily_limit})
        if "dailyLimit" in body:
            rp.daily_limit = parse_amount(body["dailyLimit"], m.currency)
        if "perPaymentMax" in body:
            rp.per_payment_max = parse_amount(body["perPaymentMax"], m.currency) if body["perPaymentMax"] else None
        if "level" in body:
            rp.level = body["level"]
        rp.save()
        log(a, request, "risk.limits_changed", merchant=m, obj=rp, data={k: str(v) for k, v in body.items()})
        return Response(merchant_detail(m))


class MerchantRevokeSessionsView(Api):
    def post(self, request, mid):
        a = admin(request, "MANAGE_SECURITY")
        m = _merchant(mid)
        n = sum(tokens.revoke_user_sessions(e.user, "admin_revoked") for e in m.employees.exclude(status="REMOVED"))
        log(a, request, "security.sessions_revoked", merchant=m, data={"sessions": n})
        return Response({"revoked": n})


# ---------------------------------------------------------------- payments, refunds, disputes


class PaymentsView(Api):
    def get(self, request):
        admin(request, "MANAGE_PAYMENTS")
        q = request.query_params
        qs = Payment.objects.select_related("provider", "merchant").order_by("-created_at")
        if mid := q.get("merchantId"):
            qs = qs.filter(merchant_id=mid)
        if st := q.get("status"):
            qs = qs.filter(status__in=st.split(","))
        if s := q.get("q"):
            qs = qs.filter(
                Q(reference__iexact=s) | Q(provider_reference__iexact=s) | Q(acquirer_reference__iexact=s) | Q(provider_request_id=s)
            )
        return Response(
            [
                present_payment(p) | {"merchantId": str(p.merchant_id), "merchantName": p.merchant.trading_name}
                for p in qs.prefetch_related("events", "refunds")[:200]
            ]
        )


class PaymentView(Api):
    def get(self, request, pid):
        admin(request, "MANAGE_PAYMENTS")
        p = Payment.objects.filter(id=pid).first()
        if p is None:
            raise NotFound()
        d = present_payment(p)
        d["providerEvents"] = [
            {"kind": e.kind, "receivedAt": iso(e.received_at), "authentic": e.authentic, "duplicates": e.duplicates, "outcome": e.outcome}
            for e in p.provider_events.order_by("received_at")
        ]
        d["feeSnapshot"] = p.fee_snapshot
        d["journals"] = [
            {"id": str(j.id), "kind": j.kind, "reference": j.reference, "postedAt": iso(j.posted_at)} for j in p.journals.all()
        ]
        return Response(d)


class PaymentRequeryView(Api):
    def post(self, request, pid):
        a = admin(request, "MANAGE_PAYMENTS")
        p = Payment.objects.filter(id=pid).first()
        if p is None:
            raise NotFound()
        p = engine.requery(p, actor=a.user, force=True)
        log(a, request, "payment.requeried", merchant=p.merchant, obj=p)
        return Response(present_payment(p))


class RefundCompleteIn(serializers.Serializer):
    providerReference = serializers.CharField(max_length=60)


class RefundCompleteView(Api):
    def post(self, request, rid):
        a = admin(request, "MANAGE_PAYMENTS")
        r = Refund.objects.filter(id=rid).select_related("payment").first()
        if r is None:
            raise NotFound()
        body = validate(RefundCompleteIn, request.data)
        r = engine.complete_refund(r, body["providerReference"], actor=a.user)
        return Response({"id": str(r.id), "status": r.status, "providerReference": r.provider_reference})


class RefundFailIn(serializers.Serializer):
    reason = serializers.CharField(min_length=3, max_length=300)


class RefundFailView(Api):
    def post(self, request, rid):
        a = admin(request, "MANAGE_PAYMENTS")
        r = Refund.objects.filter(id=rid).first()
        if r is None:
            raise NotFound()
        r = engine.fail_refund(r, validate(RefundFailIn, request.data)["reason"], actor=a.user)
        return Response({"id": str(r.id), "status": r.status})


class DisputeIn(serializers.Serializer):
    paymentId = serializers.UUIDField()
    amount = DecimalString(max_length=24)
    reason = serializers.CharField(max_length=200)
    source = serializers.ChoiceField(["CUSTOMER", "PROVIDER", "SCHEME"])
    providerCaseReference = serializers.CharField(max_length=60, required=False, allow_blank=True)
    evidenceDueDays = serializers.IntegerField(min_value=1, max_value=60, default=7)


class DisputesView(Api):
    def get(self, request):
        admin(request, "MANAGE_PAYMENTS")
        return Response(
            [present_dispute(d, internal=True) for d in Dispute.objects.select_related("payment").order_by("-created_at")[:200]]
        )

    def post(self, request):
        a = admin(request, "MANAGE_PAYMENTS")
        body = validate(DisputeIn, request.data)
        p = Payment.objects.filter(id=body["paymentId"], status=Payment.Status.SUCCESSFUL).first()
        if p is None:
            raise Validation("Disputes are opened on successful payments.")
        amount = parse_amount(body["amount"], p.currency)
        if amount > p.amount:
            raise Validation("A dispute cannot exceed the payment.")
        d = Dispute.objects.create(
            reference=refs.reference("DSP", p.merchant.time_zone),
            merchant=p.merchant,
            payment=p,
            amount=amount,
            currency=p.currency,
            reason=body["reason"],
            source=body["source"],
            provider_case_reference=body.get("providerCaseReference") or None,
            status=Dispute.Status.EVIDENCE_REQUIRED,
            evidence_due_at=timezone.now() + timedelta(days=body["evidenceDueDays"]),
        )
        from apps.notifications.services import notify

        notify(
            p.merchant,
            "PAYMENT_FAILED",
            "Payment disputed",
            f"{p.reference}: {body['reason']}. Add evidence in Welipa Business.",
            target=("payment", p.id),
            permission="ISSUE_REFUNDS",
        )
        log(a, request, "dispute.opened", merchant=p.merchant, obj=d)
        return Response(present_dispute(d, internal=True), status=201)


class DisputeActionIn(serializers.Serializer):
    action = serializers.ChoiceField(["assign", "note", "resolve"])
    note = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    outcome = serializers.ChoiceField(["WON", "LOST", "CLOSED"], required=False)


class DisputeActionView(Api):
    def post(self, request, did):
        a = admin(request, "MANAGE_PAYMENTS")
        d = Dispute.objects.filter(id=did).first()
        if d is None:
            raise NotFound()
        body = validate(DisputeActionIn, request.data)
        if body["action"] == "assign":
            d.assigned_to = a.user
            d.status = Dispute.Status.UNDER_REVIEW if d.status == Dispute.Status.OPEN else d.status
        elif body["action"] == "note":
            DisputeNote.objects.create(dispute=d, author=a.name, note=body.get("note") or "", internal=True)
        else:
            if not body.get("outcome") or not body.get("note"):
                raise Validation("Outcome and note are required.")
            d.status, d.resolution, d.resolved_at = body["outcome"], body["note"], timezone.now()
        d.save()
        log(a, request, f"dispute.{body['action']}", merchant=d.merchant, obj=d)
        return Response(present_dispute(d, internal=True))


# ---------------------------------------------------------------- finance


class TrialBalanceView(Api):
    def get(self, request):
        admin(request, "MANAGE_FINANCE")
        cur = request.query_params.get("currency", "KES")
        sandbox = request.query_params.get("sandbox") == "true"
        tb = ledger.trial_balance(cur, sandbox)
        accounts = [
            {
                "id": str(acc.id),
                "code": acc.code,
                "merchantId": str(acc.merchant_id) if acc.merchant_id else None,
                "providerId": acc.provider_id,
                "balance": fmt(ledger.balance(acc)),
            }
            for acc in LedgerAccount.objects.filter(currency=cur, sandbox=sandbox)
        ]
        return Response(
            {
                "currency": cur,
                "sandbox": sandbox,
                "debits": fmt(tb["debits"]),
                "credits": fmt(tb["credits"]),
                "balanced": tb["debits"] == tb["credits"],
                "accounts": accounts,
            }
        )


class JournalReverseIn(serializers.Serializer):
    reason = serializers.CharField(min_length=5, max_length=300)


class JournalReverseView(Api):
    def post(self, request, jid):
        a = admin(request, "MANAGE_FINANCE")
        j = Journal.objects.filter(id=jid).first()
        if j is None:
            raise NotFound()
        if hasattr(j, "reversed_by"):
            raise Conflict("Already reversed.")
        r = ledger.reverse(j, validate(JournalReverseIn, request.data)["reason"], a.user)
        log(a, request, "ledger.reversed", merchant=j.merchant, obj=r, data={"original": str(j.id)})
        return Response({"id": str(r.id), "reference": r.reference}, status=201)


class ImportView(Api):
    """CSV with columns: reference,amount,currency,status,occurred_at[,kind]."""

    parser_classes = [JSONParser, MultiPartParser]

    def post(self, request):
        a = admin(request, "MANAGE_FINANCE")
        q = request.data
        source = q.get("source")
        if source not in ("PROVIDER", "ACQUIRER", "SETTLEMENT"):
            raise Validation("source must be PROVIDER, ACQUIRER or SETTLEMENT")
        f = request.FILES.get("file")
        text = f.read().decode("utf-8-sig") if f else q.get("csv", "")
        if not text:
            raise Validation("Attach the statement CSV.")
        provider = Provider.objects.filter(id=q.get("providerId")).first() if q.get("providerId") else None
        merchant = Merchant.objects.filter(id=q.get("merchantId")).first() if q.get("merchantId") else None
        try:
            ps, pe = datetime.fromisoformat(q["periodStart"]), datetime.fromisoformat(q["periodEnd"])
        except (KeyError, ValueError):
            raise Validation("periodStart and periodEnd are ISO timestamps.")
        rows = []
        for i, row in enumerate(csv.DictReader(io.StringIO(text))):
            try:
                occurred = datetime.fromisoformat(row["occurred_at"])
                if occurred.tzinfo is None:
                    occurred = occurred.replace(tzinfo=ZoneInfo("Africa/Nairobi"))
                rows.append(
                    {
                        "reference": row["reference"].strip(),
                        "amount": str(parse_amount(row["amount"].strip(), row["currency"].strip())),
                        "currency": row["currency"].strip(),
                        "status": row.get("status", "COMPLETED"),
                        "occurredAt": occurred,
                        "kind": (row.get("kind") or "PAYMENT").upper(),
                    }
                )
            except (KeyError, ValueError, ApiError) as e:
                raise Validation(f"Row {i + 2} is not valid", {"row": i + 2, "error": str(e)})
        st = recon.import_statement(
            source=source,
            name=q.get("name") or f"{source.title()} statement",
            provider=provider,
            merchant=merchant,
            period_start=ps,
            period_end=pe,
            rows=rows,
            user=a.user,
            file_name=getattr(f, "name", ""),
        )
        log(a, request, "recon.statement_imported", merchant=merchant, obj=st, data={"rows": len(rows)})
        return Response({"id": str(st.id), "records": st.record_count}, status=201)


class ReconRunView(Api):
    def post(self, request):
        a = admin(request, "MANAGE_FINANCE")
        r = recon.run()
        log(a, request, "recon.run", obj=r)
        return Response({"id": str(r.id), "totalRecords": r.total_records, "matched": r.matched, "exceptionsFound": r.exceptions_found})


class ReconExceptionsView(Api):
    def get(self, request):
        admin(request, "MANAGE_FINANCE")
        qs = ReconException.objects.all().prefetch_related("audit")
        if st := request.query_params.get("status"):
            qs = qs.filter(status=st)
        return Response([recon.present(x) | {"merchantId": str(x.merchant_id)} for x in qs[:300]])


class ReconExceptionActionIn(serializers.Serializer):
    action = serializers.ChoiceField(["NOTE", "INVESTIGATE", "RESOLVE", "REOPEN", "ASSIGN"])
    note = serializers.CharField(max_length=500, required=False, allow_blank=True)
    code = serializers.CharField(max_length=30, required=False)


class ReconExceptionActionView(Api):
    def post(self, request, xid):
        a = admin(request, "MANAGE_FINANCE")
        x = ReconException.objects.filter(id=xid).first()
        if x is None:
            raise NotFound()
        body = validate(ReconExceptionActionIn, request.data)
        if body["action"] == "ASSIGN":
            x.assigned_to = a.user
            x.save(update_fields=["assigned_to"])
            x = recon.act(x, "NOTE", actor_name=a.name, actor=a.user, note=f"Assigned to {a.name}")
        else:
            x = recon.act(x, body["action"], actor_name=a.name, actor=a.user, note=body.get("note"), code=body.get("code"))
        log(a, request, "recon.admin_action", merchant=x.merchant, obj=x, data={"action": body["action"]})
        return Response(recon.present(x))


class BuildSettlementsView(Api):
    def post(self, request):
        a = admin(request, "MANAGE_FINANCE")
        m = _merchant(request.data.get("merchantId"))
        out = settlement_services.build_batches(m)
        log(a, request, "settlement.batches_built", merchant=m, data={"count": len(out)})
        return Response([settlement_services.present(s) for s in out], status=201)


class SettlementStatusIn(serializers.Serializer):
    status = serializers.ChoiceField(Settlement.Status.values)
    providerReference = serializers.CharField(max_length=60, required=False, allow_blank=True)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True)


class SettlementStatusView(Api):
    def post(self, request, sid):
        a = admin(request, "MANAGE_FINANCE")
        s = Settlement.objects.filter(id=sid).first()
        if s is None:
            raise NotFound()
        body = validate(SettlementStatusIn, request.data)
        s = settlement_services.set_status(
            s,
            body["status"],
            actor=a.user,
            provider_reference=body.get("providerReference") or None,
            note=body.get("note") or None,
            request=request,
        )
        return Response(settlement_services.present(s))


class AccountVerifyIn(serializers.Serializer):
    decision = serializers.ChoiceField(["VERIFY", "REJECT"])
    reason = serializers.CharField(max_length=200, required=False, allow_blank=True)


class SettlementAccountVerifyView(Api):
    def post(self, request, aid):
        a = admin(request, "MANAGE_FINANCE")
        acc = SettlementAccount.objects.filter(id=aid).first()
        if acc is None:
            raise NotFound()
        body = validate(AccountVerifyIn, request.data)
        if body["decision"] == "VERIFY":
            acc.status, acc.verified_at, acc.verified_by = SettlementAccount.Status.VERIFIED, timezone.now(), a.user
            if not SettlementAccount.objects.filter(merchant=acc.merchant, primary=True).exists():
                acc.primary = True
        else:
            acc.status, acc.rejection_reason, acc.primary = SettlementAccount.Status.REJECTED, body.get("reason") or "Not verified", False
        acc.save()
        log(a, request, f"settlement_account.{body['decision'].lower()}", merchant=acc.merchant, obj=acc)
        return Response(settlement_services.present_account(acc))


class FeeRuleIn(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    party = serializers.ChoiceField(FeeRule.Party.values)
    kind = serializers.ChoiceField(FeeRule.Kind.values)
    rate = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=Decimal("0"), max_value=Decimal("1"), required=False)
    fixed = DecimalString(max_length=24, required=False)
    country = serializers.CharField(max_length=2, required=False, allow_blank=True)
    method = serializers.CharField(max_length=16, required=False, allow_blank=True)
    providerId = serializers.CharField(max_length=40, required=False, allow_blank=True)
    merchantId = serializers.UUIDField(required=False, allow_null=True)
    effectiveFrom = serializers.DateTimeField(required=False)
    placeholder = serializers.BooleanField(default=False)


def present_fee(r: FeeRule) -> dict:
    return {
        "id": str(r.id),
        "name": r.name,
        "party": r.party,
        "kind": r.kind,
        "rate": str(r.rate),
        "fixed": fmt(r.fixed),
        "country": r.country_id,
        "method": r.method,
        "providerId": r.provider_id,
        "merchantId": str(r.merchant_id) if r.merchant_id else None,
        "effectiveFrom": iso(r.effective_from),
        "effectiveTo": iso(r.effective_to),
        "active": r.active,
        "placeholder": r.placeholder,
    }


class FeeRulesView(Api):
    def get(self, request):
        admin(request, "MANAGE_FINANCE")
        return Response([present_fee(r) for r in FeeRule.objects.order_by("-created_at")[:500]])

    def post(self, request):
        a = admin(request, "MANAGE_FINANCE")
        b = validate(FeeRuleIn, request.data)
        start = b.get("effectiveFrom") or timezone.now()
        if start < timezone.now() - timedelta(minutes=1):
            raise Validation("Fee rules cannot start in the past: existing payments keep the fees they were quoted.")
        r = FeeRule.objects.create(
            name=b["name"],
            party=b["party"],
            kind=b["kind"],
            rate=b.get("rate") or 0,
            fixed=parse_amount(b["fixed"], "KES", allow_zero=True) if b.get("fixed") else 0,
            country_id=b.get("country") or None,
            currency={"KE": "KES", "TZ": "TZS"}.get(b.get("country") or "", ""),
            method=b.get("method") or "",
            provider_id=b.get("providerId") or None,
            merchant_id=b.get("merchantId"),
            effective_from=start,
            placeholder=b["placeholder"],
        )
        log(a, request, "fees.rule_created", obj=r, data=present_fee(r))
        return Response(present_fee(r), status=201)


class FeeRuleRetireView(Api):
    def post(self, request, fid):
        a = admin(request, "MANAGE_FINANCE")
        r = FeeRule.objects.filter(id=fid, effective_to__isnull=True).first()
        if r is None:
            raise NotFound()
        r.effective_to = timezone.now()
        r.save(update_fields=["effective_to"])
        log(a, request, "fees.rule_retired", obj=r)
        return Response(present_fee(r))


class RegulatoryReportView(Api):
    """Per-merchant verified collections for a period (CSV), for regulatory and partner reporting."""

    def get(self, request):
        a = admin(request, "MANAGE_FINANCE")
        try:
            frm, to = date.fromisoformat(request.query_params["from"]), date.fromisoformat(request.query_params["to"])
        except (KeyError, ValueError):
            raise Validation("from and to use YYYY-MM-DD")
        country = request.query_params.get("country", "KE")
        tz = ZoneInfo({"KE": "Africa/Nairobi", "TZ": "Africa/Dar_es_Salaam"}.get(country, "UTC"))
        start = datetime.combine(frm, datetime.min.time(), tzinfo=tz)
        end = datetime.combine(to + timedelta(days=1), datetime.min.time(), tzinfo=tz)
        rows = (
            Payment.objects.filter(
                merchant__country_id=country,
                status="SUCCESSFUL",
                verified=True,
                sandbox=False,
                completed_at__gte=start,
                completed_at__lt=end,
            )
            .values("merchant__merchant_code", "merchant__legal_name", "method")
            .annotate(n=Count("id"), gross=Sum("amount"), fees=Sum("fee"), refunds=Sum("refunded_amount"))
        )
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["merchant_id", "legal_name", "method", "count", "gross", "fees", "refunds", "currency"])
        for r in rows:
            w.writerow(
                [
                    r["merchant__merchant_code"],
                    r["merchant__legal_name"],
                    r["method"],
                    r["n"],
                    fmt(r["gross"]),
                    fmt(r["fees"]),
                    fmt(r["refunds"]),
                    {"KE": "KES", "TZ": "TZS"}.get(country, ""),
                ]
            )
        log(a, request, "report.regulatory_exported", data={"country": country, "from": str(frm), "to": str(to)})
        resp = HttpResponse(buf.getvalue(), content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = f'attachment; filename="regulatory-{country}-{frm}-{to}.csv"'
        return resp


# ---------------------------------------------------------------- providers


def present_provider(p: Provider) -> dict:
    return {
        "id": p.id,
        "country": p.country_id,
        "name": p.name,
        "displayName": p.label,
        "category": p.category,
        "status": p.status,
        "currencies": p.currencies,
        "methods": p.methods,
        "integration": p.integration,
        "capabilities": p.capabilities,
        "productionApproved": p.production_approved,
        "approvalNote": p.approval_note,
        "settlementConfig": p.settlement_config,
        "health": p.health,
        "lastCallbackAt": iso(p.last_callback_at),
    }


class ProvidersView(Api):
    def get(self, request):
        admin(request, "MANAGE_PROVIDERS")
        return Response([present_provider(p) for p in Provider.objects.all()])


class ProviderPatchIn(serializers.Serializer):
    status = serializers.ChoiceField(Provider.Status.values, required=False)
    health = serializers.ChoiceField(Provider.Health.values, required=False)
    productionApproved = serializers.BooleanField(required=False)
    approvalNote = serializers.CharField(max_length=300, required=False, allow_blank=True)


class ProviderView(Api):
    def patch(self, request, prov):
        a = admin(request, "MANAGE_PROVIDERS")
        p = Provider.objects.filter(id=prov).first()
        if p is None:
            raise NotFound()
        b = validate(ProviderPatchIn, request.data)
        if b.get("productionApproved") or b.get("status") == "LIVE":
            if "SUPERADMIN" not in a.profile.roles:
                raise Forbidden("Only a super-administrator can approve a provider for live money.")
            if not b.get("approvalNote"):
                raise Validation("Record the approval evidence (agreement, certification) in approvalNote.")
            if (
                p.integration == Provider.Integration.NONE
                or p.integration == Provider.Integration.LIPA_SOFTPOS
                and p.status == Provider.Status.INTEGRATION_PENDING
                and b.get("status") != "CERTIFICATION"
            ):
                raise Conflict("This provider has no completed integration; it cannot go live.")
        for k, f in (
            ("status", "status"),
            ("health", "health"),
            ("productionApproved", "production_approved"),
            ("approvalNote", "approval_note"),
        ):
            if k in b:
                setattr(p, f, b[k])
        p.save()
        log(a, request, "provider.updated", obj=p, data={k: str(v) for k, v in b.items()})
        return Response(present_provider(p))


class ConfigIn(serializers.Serializer):
    providerId = serializers.CharField(max_length=40)
    branchId = serializers.UUIDField(required=False, allow_null=True)
    mode = serializers.ChoiceField(MerchantProviderConfig.Mode.values)
    shortcode = serializers.CharField(max_length=20, required=False, allow_blank=True)
    shortcodeType = serializers.ChoiceField(["PAYBILL", "TILL"], required=False)
    tillNumber = serializers.CharField(max_length=20, required=False, allow_blank=True)
    accountReference = serializers.CharField(max_length=12, required=False, allow_blank=True)
    consumerKey = serializers.CharField(max_length=200, required=False, allow_blank=True)
    consumerSecret = serializers.CharField(max_length=200, required=False, allow_blank=True)
    passkey = serializers.CharField(max_length=200, required=False, allow_blank=True)
    initiatorName = serializers.CharField(max_length=60, required=False, allow_blank=True)
    securityCredential = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    acquirerMerchantId = serializers.CharField(max_length=60, required=False, allow_blank=True)


FIELDS = {
    "shortcode": "shortcode",
    "shortcodeType": "shortcode_type",
    "tillNumber": "till_number",
    "accountReference": "account_reference",
    "consumerKey": "consumer_key",
    "consumerSecret": "consumer_secret",
    "passkey": "passkey",
    "initiatorName": "initiator_name",
    "securityCredential": "security_credential",
    "acquirerMerchantId": "acquirer_merchant_id",
}


class MerchantConfigsView(Api):
    """Merchant credentials are write-only: responses show masked values only."""

    def get(self, request, mid):
        admin(request, "MANAGE_PROVIDERS")
        return Response([c.masked() for c in _merchant(mid).provider_configs.all()])

    def post(self, request, mid):
        a = admin(request, "MANAGE_PROVIDERS")
        m = _merchant(mid)
        b = validate(ConfigIn, request.data)
        p = Provider.objects.filter(id=b["providerId"], country=m.country).first()
        if p is None:
            raise Validation("Unknown provider for this market")
        if b["mode"] == "SIMULATED":
            from django.conf import settings

            if not settings.SANDBOX_PROVIDERS_ENABLED:
                raise Validation("Simulated providers are disabled in this environment.")
        branch = m.branches.filter(id=b.get("branchId")).first() if b.get("branchId") else None
        cfg, _ = MerchantProviderConfig.objects.get_or_create(merchant=m, provider=p, branch=branch, defaults={"mode": b["mode"]})
        cfg.mode = b["mode"]
        cfg.status = MerchantProviderConfig.Status.PENDING
        for k, f in FIELDS.items():
            if b.get(k) not in (None, ""):
                setattr(cfg, f, b[k])
        cfg.save()
        if branch and cfg.till_number:
            branch.till_label = f"Till ••{cfg.till_number[-3:]}"
            branch.save(update_fields=["till_label"])
        log(
            a,
            request,
            "provider.config_saved",
            merchant=m,
            obj=cfg,
            data={"provider": p.id, "mode": cfg.mode, "fields": sorted(k for k in FIELDS if b.get(k))},
        )
        return Response(cfg.masked(), status=201)


class ConfigActivateView(Api):
    def post(self, request, cid):
        a = admin(request, "MANAGE_PROVIDERS")
        cfg = MerchantProviderConfig.objects.filter(id=cid).select_related("provider", "merchant").first()
        if cfg is None:
            raise NotFound()
        missing = []
        if cfg.provider.integration == Provider.Integration.DARAJA and cfg.mode != "SIMULATED":
            missing = [
                k
                for k, f in (
                    ("shortcode", "shortcode"),
                    ("consumerKey", "consumer_key"),
                    ("consumerSecret", "consumer_secret"),
                    ("passkey", "passkey"),
                )
                if not getattr(cfg, f)
            ]
        if missing:
            raise Conflict("Credentials are incomplete.", {"missing": missing})
        if cfg.mode == "PRODUCTION" and not cfg.provider.production_approved:
            raise Conflict("The provider is not approved for production yet.")
        if cfg.mode != "SIMULATED" and cfg.provider.integration == Provider.Integration.DARAJA:
            from integrations.base.adapters import ProviderError, ProviderUnreachable
            from integrations.daraja.client import access_token

            try:
                access_token(cfg)  # proves the credentials work before activation
            except ProviderError as e:
                raise Conflict(f"M-Pesa rejected the credentials: {e.message}")
            except ProviderUnreachable:
                raise ApiError("PROVIDER_UNAVAILABLE", "Could not reach M-Pesa to check the credentials.", status=503)
        cfg.status, cfg.activated_at = MerchantProviderConfig.Status.ACTIVE, timezone.now()
        cfg.save()
        log(a, request, "provider.config_activated", merchant=cfg.merchant, obj=cfg)
        return Response(cfg.masked())


class ConfigRegisterC2BView(Api):
    def post(self, request, cid):
        a = admin(request, "MANAGE_PROVIDERS")
        cfg = MerchantProviderConfig.objects.filter(id=cid, provider__integration="DARAJA").exclude(mode="SIMULATED").first()
        if cfg is None:
            raise NotFound()
        from django.conf import settings

        from integrations.base.adapters import ProviderError, ProviderUnreachable
        from integrations.daraja.client import c2b_register

        raw = token(24)
        base = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/api/v1/callbacks/mpesa/c2b/{cfg.id}/{raw}"
        try:
            res = c2b_register(cfg, f"{base}/confirmation", f"{base}/validation")
        except (ProviderError, ProviderUnreachable) as e:
            raise ApiError("PROVIDER_UNAVAILABLE", f"C2B registration failed: {e}", status=503)
        if str(res.get("ResponseCode", "")) not in ("0", "00000000") and "success" not in str(res.get("ResponseDescription", "")).lower():
            raise Conflict("M-Pesa did not accept the C2B URLs.", {"provider": {k: v for k, v in res.items() if k != "_status"}})
        cfg.extra = {**(cfg.extra or {}), "c2bTokenHash": hash_secret(raw)}
        cfg.c2b_registered_at = timezone.now()
        cfg.save()
        log(a, request, "provider.c2b_registered", merchant=cfg.merchant, obj=cfg)
        return Response(cfg.masked())


class CallbackHealthView(Api):
    def get(self, request):
        admin(request, "MANAGE_PROVIDERS")
        since = timezone.now() - timedelta(hours=24)
        ev = ProviderEvent.objects.filter(received_at__gte=since)
        rejected = AuditLog.objects.filter(action="security.callback_rejected", at__gte=since).count()
        return Response(
            {
                "since": iso(since),
                "rejectedCallbacks": rejected,
                "providers": [
                    {
                        "id": p.id,
                        "health": p.health,
                        "lastCallbackAt": iso(p.last_callback_at),
                        "events24h": ev.filter(provider=p).count(),
                        "duplicates24h": ev.filter(provider=p).aggregate(s=Sum("duplicates"))["s"] or 0,
                        "unprocessed": ev.filter(provider=p, processed_at__isnull=True).count(),
                    }
                    for p in Provider.objects.exclude(category="CARD_SCHEME").filter(country__enabled=True)
                ],
            }
        )


# ---------------------------------------------------------------- security


class AuditLogsView(Api):
    def get(self, request):
        admin(request, "MANAGE_SECURITY")
        qs = AuditLog.objects.all()
        if mid := request.query_params.get("merchantId"):
            qs = qs.filter(merchant_id=mid)
        if act := request.query_params.get("action"):
            qs = qs.filter(action__startswith=act)
        return Response(
            [
                {
                    "id": str(x.id),
                    "at": iso(x.at),
                    "actorType": x.actor_type,
                    "actorUserId": str(x.actor_user_id) if x.actor_user_id else None,
                    "merchantId": str(x.merchant_id) if x.merchant_id else None,
                    "action": x.action,
                    "objectType": x.object_type,
                    "objectId": x.object_id,
                    "ip": x.ip,
                    "requestId": x.request_id,
                    "data": x.data,
                }
                for x in qs[:500]
            ]
        )


class AdminUserIn(serializers.Serializer):
    phone = serializers.RegexField(r"^\+\d{10,15}$")
    firstName = serializers.CharField(max_length=80)
    lastName = serializers.CharField(max_length=80)
    email = serializers.EmailField()
    roles = serializers.ListField(child=serializers.ChoiceField(list(ADMIN_ROLES)), allow_empty=False)


class AdminUsersView(Api):
    def get(self, request):
        admin(request, "MANAGE_SECURITY")
        return Response(
            [
                {
                    "id": str(p.user_id),
                    "phone": p.user.phone,
                    "name": f"{p.user.first_name} {p.user.last_name}",
                    "roles": p.roles,
                    "active": p.active,
                }
                for p in AdminProfile.objects.select_related("user")
            ]
        )

    @transaction.atomic
    def post(self, request):
        a = admin(request, "MANAGE_SECURITY")
        b = validate(AdminUserIn, request.data)
        if "SUPERADMIN" in b["roles"] and "SUPERADMIN" not in a.profile.roles:
            raise Forbidden("Only a super-administrator can create another.")
        if User.objects.filter(phone=b["phone"]).exists():
            raise Conflict("This phone already has an account.")
        password = token(18)
        u = User.objects.create_superuser(
            phone=b["phone"], password=password, first_name=b["firstName"], last_name=b["lastName"], email=b["email"]
        )
        u.is_superuser = False
        u.mfa_secret = totp.new_secret()
        u.save()
        AdminProfile.objects.create(user=u, roles=b["roles"])
        log(a, request, "security.admin_created", obj=u, data={"roles": b["roles"]})
        # Shown once, to be handed over securely; never stored in clear.
        return Response({"id": str(u.id), "temporaryPassword": password, "totpSecret": u.mfa_secret, "roles": b["roles"]}, status=201)


class IncidentIn(serializers.Serializer):
    title = serializers.CharField(max_length=160)
    severity = serializers.ChoiceField(SecurityIncident.Severity.values)
    description = serializers.CharField(max_length=5000)
    merchantId = serializers.UUIDField(required=False, allow_null=True)
    status = serializers.ChoiceField(["OPEN", "CONTAINED", "RESOLVED"], required=False)


def present_incident(i):
    return {
        "id": str(i.id),
        "title": i.title,
        "severity": i.severity,
        "status": i.status,
        "description": i.description,
        "merchantId": str(i.merchant_id) if i.merchant_id else None,
        "createdAt": iso(i.created_at),
        "resolvedAt": iso(i.resolved_at),
    }


class IncidentsView(Api):
    def get(self, request):
        admin(request, "MANAGE_SECURITY")
        return Response([present_incident(i) for i in SecurityIncident.objects.order_by("-created_at")[:200]])

    def post(self, request):
        a = admin(request, "MANAGE_SECURITY")
        b = validate(IncidentIn, request.data)
        i = SecurityIncident.objects.create(
            title=b["title"], severity=b["severity"], description=b["description"], merchant_id=b.get("merchantId"), reported_by=a.user
        )
        log(a, request, "security.incident_opened", obj=i)
        return Response(present_incident(i), status=201)


class IncidentView(Api):
    def patch(self, request, iid):
        a = admin(request, "MANAGE_SECURITY")
        i = SecurityIncident.objects.filter(id=iid).first()
        if i is None:
            raise NotFound()
        st = request.data.get("status")
        if st not in ("OPEN", "CONTAINED", "RESOLVED"):
            raise Validation("status must be OPEN, CONTAINED or RESOLVED")
        i.status = st
        i.resolved_at = timezone.now() if st == "RESOLVED" else None
        i.save()
        log(a, request, "security.incident_updated", obj=i, data={"status": st})
        return Response(present_incident(i))


class FraudAlertsView(Api):
    def get(self, request):
        admin(request, "MANAGE_MERCHANTS")
        return Response(
            [
                {
                    "id": str(f.id),
                    "merchantId": str(f.merchant_id),
                    "paymentId": str(f.payment_id) if f.payment_id else None,
                    "rule": f.rule,
                    "severity": f.severity,
                    "status": f.status,
                    "detail": f.detail,
                    "createdAt": iso(f.created_at),
                }
                for f in FraudAlert.objects.order_by("-created_at")[:300]
            ]
        )


class FraudAlertCloseView(Api):
    def post(self, request, fid):
        a = admin(request, "MANAGE_MERCHANTS")
        f = FraudAlert.objects.filter(id=fid).first()
        if f is None:
            raise NotFound()
        f.status, f.closed_at, f.closed_by = FraudAlert.Status.CLOSED, timezone.now(), a.user
        f.save()
        log(a, request, "risk.alert_closed", merchant=f.merchant, obj=f)
        return Response({"id": str(f.id), "status": f.status})
