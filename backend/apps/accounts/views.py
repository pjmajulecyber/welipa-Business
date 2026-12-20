from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.audit import services as audit
from apps.merchants.models import Branch
from apps.team.models import Employee, NotificationSettings
from apps.team.presenters import employee as present_employee
from common.api import E164, Api, ctx, validate
from common.exceptions import ApiError, Conflict, Forbidden, NotFound
from common.throttling import OtpThrottle

from . import otp, tokens
from .models import Device, User


class RegisterIn(serializers.Serializer):
    phone = serializers.RegexField(E164)
    language = serializers.ChoiceField(["en", "sw"])


class LoginIn(serializers.Serializer):
    phone = serializers.RegexField(E164)
    deviceId = serializers.CharField(max_length=80)


class RecoveryIn(serializers.Serializer):
    phone = serializers.RegexField(E164)


class VerifyIn(serializers.Serializer):
    challengeId = serializers.CharField(max_length=64)
    code = serializers.RegexField(r"^\d{4,8}$")


def live_membership(user) -> Employee | None:
    if user is None:
        return None
    return Employee.objects.select_related("merchant").filter(user=user).exclude(status=Employee.Status.REMOVED).first()


def _check_can_sign_in(phone: str) -> Employee:
    user = User.objects.filter(phone=phone).first()
    e = live_membership(user)
    if e is None or not user.is_active:
        raise NotFound("No Welipa Business account uses this number.")
    if e.status == Employee.Status.SUSPENDED:
        raise ApiError("ACCOUNT_LOCKED", "Your access has been suspended by the business owner.", status=403)
    return e


class PublicApi(Api):
    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [OtpThrottle]


class RegisterView(PublicApi):
    def post(self, request):
        body = validate(RegisterIn, request.data)
        user = User.objects.filter(phone=body["phone"]).first()
        e = live_membership(user)
        if e is not None and (e.merchant_id or e.role != "OWNER"):
            raise Conflict("This number already has a Welipa Business account. Sign in instead.")
        return Response(otp.start(body["phone"], "register"))


class LoginView(PublicApi):
    def post(self, request):
        body = validate(LoginIn, request.data)
        _check_can_sign_in(body["phone"])
        return Response(otp.start(body["phone"], "login", body["deviceId"]))


class RecoveryView(PublicApi):
    def post(self, request):
        body = validate(RecoveryIn, request.data)
        _check_can_sign_in(body["phone"])
        return Response(otp.start(body["phone"], "recovery"))


def _device_for(user, e: Employee, client_id: str) -> tuple[Device, bool]:
    client_id = (client_id or "this-device")[:80]
    d = Device.objects.filter(assigned_user=user, client_id=client_id).first()
    if d:
        if e.merchant_id and d.merchant_id != e.merchant_id:
            d.merchant_id = e.merchant_id
            d.save(update_fields=["merchant"])
        return d, False
    branch = e.branches.first() if not e.business_wide else None
    if branch is None and e.merchant_id:
        branch = Branch.objects.filter(merchant_id=e.merchant_id).order_by("created_at").first()
    d = Device.objects.create(
        client_id=client_id,
        merchant_id=e.merchant_id,
        assigned_user=user,
        branch=branch,
        name="This phone",
        model="Phone",
        # ELIGIBLE = may try to activate; the SoftPOS partner's attestation decides.
        softpos=Device.SoftPos.ELIGIBLE,
    )
    return d, True


class VerifyPhoneView(PublicApi):
    def post(self, request):
        body = validate(VerifyIn, request.data)
        # Checked outside the sign-in transaction so a failed attempt is always counted.
        ch = otp.verify(body["challengeId"], body["code"])
        return self._sign_in(request, ch)

    @transaction.atomic
    def _sign_in(self, request, ch):
        user = User.objects.filter(phone=ch.phone).first()
        if ch.purpose == "register":
            if user is None:
                user = User.objects.create_user(phone=ch.phone)
            e = live_membership(user)
            if e is None:
                e = Employee.objects.create(user=user, merchant=None, role="OWNER", status=Employee.Status.ACTIVE)
        else:
            e = _check_can_sign_in(ch.phone)
            user = e.user
        if e.status == Employee.Status.INVITED:
            e.status = Employee.Status.ACTIVE
        e.last_active_at = timezone.now()
        e.save(update_fields=["status", "last_active_at"])
        device, new_device = _device_for(user, e, ch.device_id)
        if ch.purpose == "recovery":
            tokens.revoke_user_sessions(user, "recovery")
        session = tokens.start_session(user, device=device, ip=audit.client_ip(request))
        audit.record(
            "auth.signed_in",
            request=request,
            actor_type="MERCHANT_USER",
            user=user,
            employee=e,
            merchant=e.merchant,
            activity="SIGNED_IN",
            detail=ch.purpose if ch.purpose != "login" else None,
            data={"device": str(device.id), "newDevice": new_device},
        )
        if new_device and e.merchant_id and ch.purpose != "register":
            from apps.notifications.services import notify_employee

            notify_employee(
                e,
                "SECURITY",
                "New sign-in",
                "Your account was used to sign in on a new device. If this wasn't you, tell your business owner now.",
            )
        return Response({"tokens": tokens.issue(session), "isNewUser": e.merchant_id is None})


class RefreshView(Api):
    authentication_classes: list = []
    permission_classes = [AllowAny]

    def post(self, request):
        raw = (request.data or {}).get("refreshToken") if isinstance(request.data, dict) else None
        if not isinstance(raw, str) or not raw:
            raise ApiError("UNAUTHORIZED", status=401)
        return Response(tokens.rotate(raw))


class LogoutView(Api):
    def post(self, request):
        c = ctx(request)
        c.session.revoke("logout")
        audit.by_staff(c, request, "auth.signed_out", activity="SIGNED_OUT")
        return Response({})


def me_body(c) -> dict:
    e = c.employee
    active = None
    s = c.session
    if (
        s.active_branch_id
        and e.merchant_id
        and Branch.objects.filter(id=s.active_branch_id, merchant_id=e.merchant_id).exists()
        and e.branch_allowed(s.active_branch_id)
    ):
        active = str(s.active_branch_id)
    if active is None and e.merchant_id:
        b = e.branches.order_by("created_at").first() if not e.business_wide else None
        if b is None and e.business_wide:
            b = Branch.objects.filter(merchant_id=e.merchant_id).order_by("created_at").first()
        active = str(b.id) if b else None
    return {
        "employee": present_employee(e),
        "merchantId": str(e.merchant_id) if e.merchant_id else None,
        "activeBranchId": active,
        "deviceId": str(c.device.id) if c.device else "",
    }


class MeView(Api):
    def get(self, request):
        return Response(me_body(ctx(request)))


class ActiveBranchView(Api):
    def put(self, request):
        c = ctx(request)
        branch_id = (request.data or {}).get("branchId") if isinstance(request.data, dict) else None
        b = Branch.objects.filter(id=branch_id, merchant_id=c.employee.merchant_id).first() if _uuid(branch_id) else None
        if b is None or not c.employee.branch_allowed(b.id):
            raise Forbidden("You are not assigned to this branch.")
        c.session.active_branch = b
        c.session.save(update_fields=["active_branch"])
        return Response(me_body(c))


def _uuid(v) -> bool:
    import uuid

    try:
        uuid.UUID(str(v))
        return True
    except (ValueError, TypeError):
        return False


class NotificationSettingsIn(serializers.Serializer):
    pushEnabled = serializers.BooleanField(required=False)
    paymentSuccess = serializers.BooleanField(required=False)
    paymentFailed = serializers.BooleanField(required=False)
    settlements = serializers.BooleanField(required=False)
    reconciliation = serializers.BooleanField(required=False)
    team = serializers.BooleanField(required=False)


FIELDS = {
    "pushEnabled": "push_enabled",
    "paymentSuccess": "payment_success",
    "paymentFailed": "payment_failed",
    "settlements": "settlements",
    "reconciliation": "reconciliation",
    "team": "team",
}


def _settings_body(ns) -> dict:
    out = {k: getattr(ns, v) for k, v in FIELDS.items()}
    out["security"] = True  # security notices cannot be switched off
    return out


class NotificationSettingsView(Api):
    def get(self, request):
        ns, _ = NotificationSettings.objects.get_or_create(employee=ctx(request).employee)
        return Response(_settings_body(ns))

    def patch(self, request):
        c = ctx(request)
        body = validate(NotificationSettingsIn, request.data)
        ns, _ = NotificationSettings.objects.get_or_create(employee=c.employee)
        for k, v in body.items():
            setattr(ns, FIELDS[k], v)
        ns.save()
        return Response(_settings_body(ns))
