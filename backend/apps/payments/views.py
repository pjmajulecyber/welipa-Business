import logging
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.audit import services as audit
from apps.merchants.models import Branch
from apps.providers.capabilities import capabilities
from apps.providers.registry import Unavailable, providers_for, resolve
from common.api import E164, Api, DecimalString, ctx, idempotency_key, merchant_of, need, validate
from common.exceptions import ApiError, Forbidden, NotFound, Validation
from common.money import parse_amount
from common.throttling import CallbackThrottle
from common.timeutil import day_bounds, iso, today

from . import engine, presenters
from .models import Payment, PaymentLink

log = logging.getLogger("welipa.payments")


def visible_payments(c):
    qs = Payment.objects.filter(merchant=c.merchant)
    if c.can("VIEW_ALL_TRANSACTIONS"):
        return qs
    if c.can("VIEW_BRANCH_TRANSACTIONS"):
        return qs.filter(branch__in=c.employee.branches.all())
    if c.can("VIEW_OWN_TRANSACTIONS"):
        return qs.filter(cashier=c.employee)
    return qs.none()


def find_payment(c, pid) -> Payment:
    p = visible_payments(c).select_related("provider", "provider_config", "merchant", "branch").filter(id=pid).first()
    if p is None:
        raise NotFound()
    return engine.refresh(p)


def _full(p):
    p = Payment.objects.select_related("provider", "receipt").prefetch_related("events", "refunds").get(pk=p.pk)
    return presenters.payment(p)


class CapabilitiesView(Api):
    def get(self, request):
        c = ctx(request)
        m = merchant_of(c)
        from apps.accounts.views import me_body
        from apps.merchants.services import dev_auto_approve

        dev_auto_approve(m)
        bid = request.query_params.get("branchId") or me_body(c)["activeBranchId"]
        branch = Branch.objects.filter(id=bid, merchant=m).first() if bid and _uuid(bid) else None
        return Response(capabilities(c, m, branch))


def _uuid(v):
    import uuid

    try:
        uuid.UUID(str(v))
        return True
    except ValueError:
        return False


class CreatePaymentIn(serializers.Serializer):
    method = serializers.ChoiceField(["MOBILE_MONEY", "CARD_SOFTPOS", "QR"])
    amount = DecimalString(max_length=24)
    currency = serializers.RegexField(r"^[A-Z]{3}$")
    branchId = serializers.UUIDField()
    description = serializers.CharField(max_length=140, allow_null=True, required=False, allow_blank=True)
    providerId = serializers.CharField(max_length=40, required=False)
    customerPhone = serializers.RegexField(E164, required=False)
    expiresInSeconds = serializers.IntegerField(min_value=60, max_value=3600, required=False)
    saleId = serializers.UUIDField(required=False, allow_null=True)

    def validate(self, data):
        if data["method"] == "MOBILE_MONEY" and (not data.get("providerId") or not data.get("customerPhone")):
            raise serializers.ValidationError("providerId and customerPhone are required for mobile money")
        if data["method"] == "QR" and "expiresInSeconds" not in data:
            raise serializers.ValidationError("expiresInSeconds is required for QR")
        return data


PERIOD_DAYS = {"today": (0, 0), "yesterday": (1, 1), "7d": (6, 0), "30d": (29, 0)}


class PaymentsView(Api):
    def get(self, request):
        c = ctx(request)
        m = merchant_of(c)
        q = request.query_params
        qs = visible_payments(c).select_related("provider", "receipt").prefetch_related("events", "refunds")
        tz = m.time_zone
        period = q.get("period", "")
        frm = to = None
        if period in PERIOD_DAYS:
            back, fwd = PERIOD_DAYS[period]
            t = today(tz)
            frm, to = t - timedelta(days=back), t - timedelta(days=fwd)
        elif period == "custom":
            frm, to = _date(q.get("from")), _date(q.get("to"))
        if frm:
            qs = qs.filter(created_at__gte=day_bounds(frm, tz)[0])
        if to:
            qs = qs.filter(created_at__lt=day_bounds(to, tz)[1])

        def many(name):
            return [v for v in q.get(name, "").split(",") if v]

        if v := many("method"):
            qs = qs.filter(method__in=v)
        if v := many("providerId"):
            qs = qs.filter(provider_id__in=v)
        if v := many("branchId"):
            qs = qs.filter(branch_id__in=[x for x in v if _uuid(x)])
        if v := many("cashierId"):
            qs = qs.filter(cashier_id__in=[x for x in v if _uuid(x)])
        if v := many("settlementStatus"):
            qs = qs.filter(settlement_status__in=v)
        if v := many("status"):
            qs = qs.filter(_wire_status_q(v))
        if (lid := q.get("linkId")) and _uuid(lid):
            qs = qs.filter(link_id=lid)
        if needle := q.get("q", "").strip():
            n = needle.replace(" ", "").replace(",", "")
            qs = qs.filter(
                Q(reference__icontains=n)
                | Q(provider_reference__icontains=n)
                | Q(acquirer_reference__icontains=n)
                | Q(customer_name__icontains=needle)
                | Q(card_last4=n)
                | Q(customer_phone_masked__endswith=n[-3:] if len(n) >= 3 and n.isdigit() else "\x00")
                | Q(amount=_num(n))
            )
        qs = qs.order_by("-created_at", "-id")
        try:
            limit = max(1, min(int(q.get("limit", 30)), 500))
            start = max(0, int(q.get("cursor", 0)))
        except ValueError:
            raise Validation("Invalid cursor or limit")
        page = list(qs[start : start + limit + 1])
        items = [engine.refresh(p) if p.sandbox and p.status in Payment.UNRESOLVED else p for p in page[:limit]]
        return Response({"items": [_full(p) for p in items], "nextCursor": str(start + limit) if len(page) > limit else None})

    def post(self, request):
        c = need(request, "ACCEPT_PAYMENTS")
        m = merchant_of(c)
        key = idempotency_key(request)
        body = validate(CreatePaymentIn, request.data)
        raw = dict(request.data)
        body["amount"] = parse_amount(body["amount"], m.currency)
        body["branchId"] = str(body["branchId"])
        if body.get("saleId"):
            body["saleId"] = str(body["saleId"])
        p, replay = engine.create_payment(c, {**body, "_fingerprint": raw}, key, request)
        return Response(_full(p), status=200 if replay else 201)


def _num(s):
    from decimal import Decimal, InvalidOperation

    try:
        return Decimal(s)
    except InvalidOperation:
        return Decimal("-1")


def _date(v):
    from datetime import date

    try:
        return date.fromisoformat(v) if v else None
    except ValueError:
        raise Validation("Dates use YYYY-MM-DD")


def _wire_status_q(values: list[str]) -> Q:
    S = Payment.Status
    q = Q(pk__in=[])
    for v in values:
        if v == "SUCCESSFUL":
            q |= Q(status=S.SUCCESSFUL, refunded_amount=0)
        elif v == "PARTIALLY_REFUNDED":
            q |= Q(status=S.SUCCESSFUL, refunded_amount__gt=0) & ~Q(refunded_amount__gte=_F("amount"))
        elif v == "REFUNDED":
            q |= Q(status=S.SUCCESSFUL, refunded_amount__gte=_F("amount"))
        else:
            internal = [k for k, w in presenters.WIRE.items() if w == v]
            if internal:
                q |= Q(status__in=internal)
    return q


def _F(name):
    from django.db.models import F

    return F(name)


class PaymentView(Api):
    def get(self, request, pid):
        return Response(_full(find_payment(ctx(request), pid)))


class RequeryView(Api):
    def post(self, request, pid):
        c = ctx(request)
        p = find_payment(c, pid)
        p = engine.requery(p, actor=c.user, force=True)
        return Response(_full(p))


class CancelView(Api):
    def post(self, request, pid):
        c = need(request, "ACCEPT_PAYMENTS")
        p = find_payment(c, pid)
        return Response(_full(engine.cancel(c, p, request)))


class SoftPosResultIn(serializers.Serializer):
    sdkResultToken = serializers.CharField(min_length=1, max_length=8000)


class SoftPosResultView(Api):
    def post(self, request, pid):
        c = need(request, "ACCEPT_PAYMENTS")
        p = find_payment(c, pid)
        if p.cashier_id != c.employee.id and not c.can("VIEW_ALL_TRANSACTIONS"):
            raise Forbidden()
        body = validate(SoftPosResultIn, request.data)
        return Response(_full(engine.softpos_result(c, p, body["sdkResultToken"], request)))


class RefundIn(serializers.Serializer):
    amount = DecimalString(max_length=24)
    reason = serializers.CharField(min_length=3, max_length=200)


class RefundsView(Api):
    def post(self, request, pid):
        c = need(request, "ISSUE_REFUNDS")
        p = find_payment(c, pid)
        key = idempotency_key(request)
        body = validate(RefundIn, request.data)
        amount = parse_amount(body["amount"], p.currency)
        r = engine.request_refund(c, p, amount, body["reason"], key, dict(request.data), request)
        return Response(presenters.refund(r), status=201)


# ---------- QR and links ----------


class StaticQrView(Api):
    def get(self, request, bid):
        c = need(request, "ACCEPT_PAYMENTS", "MANAGE_BRANCHES")
        m = merchant_of(c)
        b = Branch.objects.filter(id=bid, merchant=m).first()
        if b is None or not c.employee.branch_allowed(b.id):
            raise NotFound()
        for prov in providers_for(m, "QR"):
            try:
                r = resolve(m, prov, "qr", b)
                payload, scheme = r.adapter.static_qr(m, b, r.config)
            except (Unavailable, NotImplementedError, Exception) as e:  # noqa: BLE001
                if isinstance(e, ApiError):
                    raise
                continue
            return Response(
                {
                    "branchId": str(b.id),
                    "merchantName": f"{m.trading_name} · {b.name}",
                    "tillLabel": b.till_label,
                    "payload": payload,
                    "scheme": scheme,
                    "sandbox": r.sandbox,
                }
            )
        raise ApiError(
            "METHOD_UNAVAILABLE",
            "QR payments are not available for this business yet.",
            status=409,
            details={"reason": "INTEGRATION_PENDING"},
        )


class LinkIn(serializers.Serializer):
    amount = DecimalString(max_length=24)
    currency = serializers.RegexField(r"^[A-Z]{3}$")
    description = serializers.CharField(min_length=2, max_length=140)
    branchId = serializers.UUIDField()
    customerName = serializers.CharField(max_length=80, allow_null=True, required=False)
    customerPhone = serializers.RegexField(E164, allow_null=True, required=False)
    expiresInHours = serializers.IntegerField(min_value=1, max_value=24 * 30)


def visible_links(c):
    qs = PaymentLink.objects.filter(merchant=c.merchant)
    if not c.employee.business_wide:
        qs = qs.filter(branch__in=c.employee.branches.all())
    return qs


def _expire_links(qs):
    qs.filter(status=PaymentLink.Status.ACTIVE, expires_at__lte=timezone.now()).update(status=PaymentLink.Status.EXPIRED)


class LinksView(Api):
    def get(self, request):
        c = need(request, "MANAGE_PAYMENT_LINKS", "VIEW_ALL_TRANSACTIONS")
        merchant_of(c)
        qs = visible_links(c)
        _expire_links(qs)
        if st := request.query_params.get("status"):
            qs = qs.filter(status=st)
        return Response([presenters.link(lk) for lk in qs.order_by("-created_at")[:200]])

    def post(self, request):
        c = need(request, "MANAGE_PAYMENT_LINKS")
        m = merchant_of(c)
        key = idempotency_key(request)
        body = validate(LinkIn, request.data)
        body["amount"] = parse_amount(body["amount"], m.currency)
        body["branchId"] = str(body["branchId"])
        lk, replay = engine.create_link(c, body, key, request)
        return Response(presenters.link(lk), status=200 if replay else 201)


class LinkView(Api):
    def get(self, request, lid):
        c = need(request, "MANAGE_PAYMENT_LINKS", "VIEW_ALL_TRANSACTIONS")
        _expire_links(visible_links(c).filter(id=lid))
        lk = visible_links(c).filter(id=lid).first()
        if lk is None:
            raise NotFound()
        return Response(presenters.link(lk))


class LinkCancelView(Api):
    def post(self, request, lid):
        c = need(request, "MANAGE_PAYMENT_LINKS")
        lk = visible_links(c).filter(id=lid).first()
        if lk is None:
            raise NotFound()
        _expire_links(PaymentLink.objects.filter(pk=lk.pk))
        lk.refresh_from_db()
        if lk.status != PaymentLink.Status.ACTIVE:
            raise ApiError("LINK_INACTIVE", "This link is no longer active.", status=409)
        lk.status = PaymentLink.Status.CANCELLED
        lk.save(update_fields=["status"])
        audit.by_staff(c, request, "link.cancelled", obj=lk, branch=lk.branch)
        return Response(presenters.link(lk))


# ---------- Public (customer-facing) ----------


class PublicLinkView(Api):
    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request, slug):
        lk = PaymentLink.objects.select_related("merchant").filter(slug=slug).first()
        if lk is None:
            raise NotFound()
        _expire_links(PaymentLink.objects.filter(pk=lk.pk))
        lk.refresh_from_db()
        from common.money import fmt

        return Response(
            {
                "merchantName": lk.merchant.trading_name,
                "amount": fmt(lk.amount),
                "currency": lk.currency,
                "description": lk.description,
                "status": lk.status,
                "expiresAt": iso(lk.expires_at),
                "allowedMethods": lk.allowed_methods,
                "sandbox": lk.sandbox,
                "providers": [{"id": p.id, "name": p.label} for p in providers_for(lk.merchant, "PAYMENT_LINK")],
            }
        )


class PublicLinkPayIn(serializers.Serializer):
    providerId = serializers.CharField(max_length=40)
    customerPhone = serializers.RegexField(E164)


class PublicLinkPayView(Api):
    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [CallbackThrottle]

    def post(self, request, slug):
        body = validate(PublicLinkPayIn, request.data)
        p = engine.pay_link(slug, body["providerId"], body["customerPhone"])
        return Response({"paymentReference": p.reference, "status": presenters.wire_status(p), "sandbox": p.sandbox}, status=201)


# ---------- Provider callbacks (Safaricom Daraja) ----------


def _ip(request):
    return request.META.get("REMOTE_ADDR")


def _ip_allowed(request) -> bool:
    allowed = settings.DARAJA_CALLBACK_ALLOWED_IPS
    return not allowed or _ip(request) in allowed


class StkCallbackView(Api):
    """
    Lipa na M-Pesa Online result. Daraja callbacks are not signed, so authenticity comes from:
    a per-payment secret in the URL, an optional source-IP allow-list, matching the
    CheckoutRequestID we were given, deduplication, and — for success — a status query to
    Safaricom before the payment is marked SUCCESSFUL.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [CallbackThrottle]

    def post(self, request, pid, token):
        p = Payment.objects.select_related("provider", "provider_config", "merchant").filter(id=pid).first()
        if p is None or not engine.verify_callback_token(p, token) or not _ip_allowed(request):
            audit.record(
                "security.callback_rejected",
                request=request,
                actor_type="PROVIDER",
                data={"path": "stk", "payment": str(pid), "ip": _ip(request)},
            )
            log.warning("Rejected STK callback for %s from %s", pid, _ip(request))
            return Response({"ResultCode": 1, "ResultDesc": "Rejected"}, status=403)
        payload = request.data if isinstance(request.data, dict) else {}
        outcome = engine.process_stk_callback(p, payload, authentic=True, source_ip=_ip(request))
        log.info("STK callback %s → %s", p.reference, outcome)
        return Response({"ResultCode": 0, "ResultDesc": "Accepted"})


class C2BView(Api):
    """
    C2B validation/confirmation for a merchant's registered shortcode (customer-initiated
    PayBill/Till payments). Recorded as provider events for reconciliation; they are matched to
    payments, never turned into payments without verification.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [CallbackThrottle]

    def post(self, request, config_id, token, kind):
        from apps.providers.models import MerchantProviderConfig
        from common.crypto import constant_time_equals, hash_secret

        cfg = MerchantProviderConfig.objects.filter(id=config_id).first()
        expected = (cfg.extra or {}).get("c2bTokenHash") if cfg else None
        if (
            cfg is None
            or not expected
            or not constant_time_equals(expected, hash_secret(token))
            or not _ip_allowed(request)
            or kind not in ("validation", "confirmation")
        ):
            audit.record(
                "security.callback_rejected", request=request, actor_type="PROVIDER", data={"path": f"c2b/{kind}", "ip": _ip(request)}
            )
            return Response({"ResultCode": "C2B00016", "ResultDesc": "Rejected"}, status=403)
        from .models import ProviderEvent

        data = request.data if isinstance(request.data, dict) else {}
        trans_id = str(data.get("TransID", ""))[:60]
        if kind == "confirmation" and trans_id:
            safe = {k: v for k, v in data.items() if k not in ("MSISDN", "FirstName", "MiddleName", "LastName")}
            ProviderEvent.objects.get_or_create(
                dedupe_key=f"c2b:{cfg.provider_id}:{trans_id}",
                defaults={
                    "provider_id": cfg.provider_id,
                    "kind": "C2B_CONFIRMATION",
                    "payload": safe,
                    "source_ip": _ip(request),
                    "authentic": True,
                },
            )
        return Response({"ResultCode": "0", "ResultDesc": "Accepted"})


# ---------- Receipts and sales ----------


def _receipt_for(c, rid=None, pid=None):
    from apps.sales.models import Receipt

    qs = Receipt.objects.select_related("payment", "merchant", "branch", "cashier__user").filter(payment__in=visible_payments(c))
    r = qs.filter(id=rid).first() if rid else qs.filter(payment_id=pid).first()
    if r is None:
        raise NotFound("No receipt: receipts exist only for verified successful payments.")
    return r


class ReceiptView(Api):
    def get(self, request, rid):
        from apps.sales.services import present_receipt

        return Response(present_receipt(_receipt_for(ctx(request), rid=rid)))


class PaymentReceiptView(Api):
    def get(self, request, pid):
        from apps.sales.services import present_receipt

        c = ctx(request)
        find_payment(c, pid)
        return Response(present_receipt(_receipt_for(c, pid=pid)))


class ReceiptPdfView(Api):
    def get(self, request, rid):
        from apps.sales.services import receipt_pdf

        r = _receipt_for(ctx(request), rid=rid)
        resp = HttpResponse(receipt_pdf(r), content_type="application/pdf")
        resp["Content-Disposition"] = f'inline; filename="{r.number}.pdf"'
        resp["Cache-Control"] = "no-store"
        return resp


class ReceiptShareIn(serializers.Serializer):
    channel = serializers.ChoiceField(["SMS", "EMAIL"])
    to = serializers.CharField(max_length=200)


class ReceiptShareView(Api):
    def post(self, request, rid):
        from apps.notifications.models import OutboundMessage
        from apps.sales.models import ReceiptShare
        from apps.sales.services import present_receipt
        from common import phone as phones

        c = need(request, "ACCEPT_PAYMENTS", "VIEW_ALL_TRANSACTIONS", "VIEW_BRANCH_TRANSACTIONS")
        r = _receipt_for(c, rid=rid)
        body = validate(ReceiptShareIn, request.data)
        to = body["to"].strip()
        if body["channel"] == "SMS" and not phones.is_e164(to):
            raise ApiError("INVALID_PHONE", status=422)
        if body["channel"] == "EMAIL" and "@" not in to:
            raise Validation("Enter an e-mail address")
        d = present_receipt(r)
        text = f"{d['merchant']['tradingName']}: payment receipt {d['number']} for {d['currency']} {d['total']} ({d['providerReference'] or d['paymentReference']})."
        if r.sandbox:
            text = "DEMO (no money moved). " + text
        gateway = settings.SMS_GATEWAY if body["channel"] == "SMS" else getattr(settings, "EMAIL_GATEWAY", "")
        msg = OutboundMessage.objects.create(
            merchant=c.merchant,
            channel=body["channel"],
            to=to,
            subject="Payment receipt",
            body=text,
            status="QUEUED" if gateway else "NOT_CONFIGURED",
        )
        masked = phones.mask(to) if body["channel"] == "SMS" else to[:2] + "•••" + to[to.find("@") :]
        share = ReceiptShare.objects.create(receipt=r, channel=body["channel"], to_masked=masked, message=msg, shared_by=c.employee)
        return Response({"id": str(share.id), "channel": share.channel, "to": masked, "status": msg.status}, status=202)


class SaleItemIn(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=Decimal("0.001"))
    unitPrice = DecimalString(max_length=24)


class SaleIn(serializers.Serializer):
    branchId = serializers.UUIDField()
    items = SaleItemIn(many=True, allow_empty=False)
    discount = DecimalString(max_length=24, required=False)
    tax = DecimalString(max_length=24, required=False)
    note = serializers.CharField(max_length=200, required=False, allow_null=True)


def visible_sales(c):
    from apps.sales.models import Sale

    qs = Sale.objects.filter(merchant=c.merchant)
    if c.can("VIEW_ALL_TRANSACTIONS"):
        return qs
    if c.can("VIEW_BRANCH_TRANSACTIONS"):
        return qs.filter(branch__in=c.employee.branches.all())
    return qs.filter(cashier=c.employee)


class SalesView(Api):
    def get(self, request):
        from apps.sales.services import present_sale

        c = ctx(request)
        merchant_of(c)
        return Response([present_sale(s) for s in visible_sales(c).prefetch_related("items").order_by("-created_at")[:100]])

    def post(self, request):
        from apps.sales.services import create_sale, present_sale

        c = need(request, "ACCEPT_PAYMENTS")
        m = merchant_of(c)
        body = validate(SaleIn, request.data)
        b = Branch.objects.filter(id=body["branchId"], merchant=m).first()
        if b is None or not c.employee.branch_allowed(b.id):
            raise Forbidden("You are not assigned to this branch.")
        items = [
            {"name": i["name"], "quantity": i["quantity"], "unitPrice": parse_amount(i["unitPrice"], m.currency)} for i in body["items"]
        ]
        discount = (
            parse_amount(body["discount"], m.currency, allow_zero=True)
            if body.get("discount")
            else parse_amount("0", m.currency, allow_zero=True)
        )
        tax = parse_amount(body["tax"], m.currency, allow_zero=True) if body.get("tax") else parse_amount("0", m.currency, allow_zero=True)
        s = create_sale(c, b, items, discount, tax, body.get("note"))
        return Response(present_sale(s), status=201)


class SaleView(Api):
    def get(self, request, sid):
        from apps.sales.services import present_sale

        s = visible_sales(ctx(request)).filter(id=sid).first()
        if s is None:
            raise NotFound()
        return Response(present_sale(s))


class SaleCancelView(Api):
    def post(self, request, sid):
        from apps.sales.models import Sale
        from apps.sales.services import present_sale

        c = need(request, "ACCEPT_PAYMENTS")
        s = visible_sales(c).filter(id=sid).first()
        if s is None:
            raise NotFound()
        if s.status != Sale.Status.OPEN or s.payments.filter(status__in=Payment.UNRESOLVED + Payment.SUCCESS_LIKE).exists():
            raise ApiError(
                "NOT_CANCELLABLE", "A paid sale or one with a payment in progress can't be cancelled; refund it instead.", status=409
            )
        s.status, s.cancelled_at = Sale.Status.CANCELLED, timezone.now()
        s.save(update_fields=["status", "cancelled_at"])
        return Response(present_sale(s))
