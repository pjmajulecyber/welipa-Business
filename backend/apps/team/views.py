from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response

from apps.accounts.models import Device, User
from apps.accounts.tokens import revoke_user_sessions
from apps.audit import services as audit
from apps.audit.models import AuditLog
from apps.merchants.models import Branch
from common.api import E164, Api, ctx, merchant_of, need, validate
from common.exceptions import Conflict, Forbidden, NotFound, Validation

from . import presenters
from .models import Employee, Role
from .roles import BUSINESS_WIDE_ROLES, OWNER_ONLY, PERMISSIONS, ROLE_PERMISSIONS, ROLE_TEMPLATES

ASSIGNABLE = ["ADMIN", "BRANCH_MANAGER", "CASHIER", "ACCOUNTANT"]


class InviteIn(serializers.Serializer):
    firstName = serializers.CharField(min_length=1, max_length=80)
    lastName = serializers.CharField(min_length=1, max_length=80)
    phone = serializers.RegexField(E164)
    email = serializers.EmailField(allow_null=True, required=False)
    role = serializers.ChoiceField(ASSIGNABLE)
    customRoleId = serializers.UUIDField(required=False, allow_null=True)
    branchIds = serializers.ListField(child=serializers.UUIDField(), required=False, default=list)


class UpdateIn(serializers.Serializer):
    role = serializers.ChoiceField(ASSIGNABLE, required=False)
    customRoleId = serializers.UUIDField(required=False, allow_null=True)
    branchIds = serializers.ListField(child=serializers.UUIDField(), required=False)
    status = serializers.ChoiceField(["ACTIVE", "SUSPENDED", "REMOVED"], required=False)


def _check_grant(c, perms: list[str]):
    """No privilege escalation: you can only grant permissions you hold yourself."""
    mine = set(c.permissions)
    if c.employee.role != "OWNER" and (set(perms) - mine or set(perms) & OWNER_ONLY):
        raise Forbidden("You can't give someone more access than you have.")


def _branches(c, ids) -> list[Branch]:
    found = list(Branch.objects.filter(merchant=c.merchant, id__in=ids))
    if len(found) != len(set(ids)):
        raise Validation("Unknown branch", {"fields": {"branchIds": ["Choose branches from your business."]}})
    if not c.employee.business_wide and any(not c.employee.branch_allowed(b.id) for b in found):
        raise Forbidden("You can only assign branches you manage.")
    return found


def _custom_role(c, role_id, base_role):
    if not role_id:
        return None
    r = Role.objects.filter(id=role_id, merchant=c.merchant).first()
    if r is None:
        raise Validation("Unknown role")
    if r.base_role != base_role:
        raise Validation("This custom role is based on a different role.")
    return r


def team_qs(c):
    return Employee.objects.filter(merchant=c.merchant).exclude(status=Employee.Status.REMOVED).select_related("user", "custom_role")


class EmployeesView(Api):
    def get(self, request):
        c = need(request, "MANAGE_TEAM")
        merchant_of(c)
        qs = team_qs(c)
        if not c.employee.business_wide:
            qs = qs.filter(branches__in=c.employee.branches.all()).distinct()
        return Response([presenters.employee(e) for e in qs.order_by("invited_at")])

    @transaction.atomic
    def post(self, request):
        c = need(request, "MANAGE_TEAM")
        m = merchant_of(c)
        body = validate(InviteIn, request.data)
        custom = _custom_role(c, body.get("customRoleId"), body["role"])
        _check_grant(c, custom.permissions if custom else ROLE_PERMISSIONS[body["role"]])
        wide = body["role"] in BUSINESS_WIDE_ROLES
        branches = [] if wide else _branches(c, body["branchIds"])
        if not wide and not branches:
            raise Validation("Choose at least one branch", {"fields": {"branchIds": ["Choose at least one branch."]}})
        user = User.objects.filter(phone=body["phone"]).first()
        if user and Employee.objects.filter(user=user).exclude(status=Employee.Status.REMOVED).exists():
            raise Conflict("Someone already uses this number with Welipa Business.")
        if user is None:
            user = User.objects.create_user(phone=body["phone"])
        user.first_name, user.last_name, user.email = body["firstName"], body["lastName"], body.get("email")
        user.save()
        e = Employee.objects.create(
            user=user, merchant=m, role=body["role"], custom_role=custom, status=Employee.Status.INVITED, invited_by=c.employee
        )
        e.branches.set(branches)
        audit.by_staff(c, request, "team.invited", obj=e, activity="TEAM_UPDATED", detail=f"Invited {e.full_name}", data={"role": e.role})
        from apps.notifications.services import notify_employee

        notify_employee(
            c.employee,
            "TEAM",
            "Invitation sent",
            f"{e.full_name} can now sign in with their phone number as {e.role.replace('_', ' ').lower()}.",
            ("employee", e.id),
        )
        return Response(presenters.employee(e), status=201)


class EmployeeView(Api):
    def _get(self, c, eid) -> Employee:
        e = team_qs(c).filter(id=eid).first()
        if e is None or (
            not c.employee.business_wide and not e.branches.filter(id__in=c.employee.branches.all()).exists() and e.id != c.employee.id
        ):
            raise NotFound()
        return e

    def get(self, request, eid):
        c = need(request, "MANAGE_TEAM")
        return Response(presenters.employee(self._get(c, eid)))

    @transaction.atomic
    def patch(self, request, eid):
        c = need(request, "MANAGE_TEAM")
        e = self._get(c, eid)
        if e.role == "OWNER":
            raise Forbidden("The owner cannot be changed here.")
        if e.id == c.employee.id:
            raise Forbidden("You cannot change your own access.")
        _check_grant(c, e.permissions)  # can't manage someone with more access than you
        body = validate(UpdateIn, request.data)
        changes = {}
        if "role" in body or "customRoleId" in body:
            role = body.get("role", e.role)
            custom = (
                _custom_role(c, body.get("customRoleId"), role)
                if "customRoleId" in body
                else (e.custom_role if e.custom_role and e.custom_role.base_role == role else None)
            )
            _check_grant(c, custom.permissions if custom else ROLE_PERMISSIONS[role])
            e.role, e.custom_role = role, custom
            changes["role"] = role
            if role in BUSINESS_WIDE_ROLES:
                e.branches.clear()
        if "branchIds" in body and e.role not in BUSINESS_WIDE_ROLES:
            branches = _branches(c, body["branchIds"])
            if not branches:
                raise Validation("Choose at least one branch")
            e.branches.set(branches)
            changes["branches"] = len(branches)
        if "status" in body:
            if body["status"] == "ACTIVE" and e.status == Employee.Status.INVITED:
                pass  # becomes active when they first sign in
            else:
                e.status = body["status"]
            changes["status"] = body["status"]
            if body["status"] != "ACTIVE":
                revoke_user_sessions(e.user, f"employee_{body['status'].lower()}")
        e.save()
        audit.by_staff(c, request, "team.updated", obj=e, activity="TEAM_UPDATED", detail=f"Updated {e.full_name}", data=changes)
        return Response(presenters.employee(e))


class EmployeeSessionsRevokeView(Api):
    """Sign someone out of every device (e.g. lost phone)."""

    def post(self, request, eid):
        c = need(request, "MANAGE_TEAM")
        e = EmployeeView()._get(c, eid)
        if e.role == "OWNER" and c.employee.id != e.id:
            raise Forbidden()
        n = revoke_user_sessions(e.user, "revoked_by_manager")
        audit.by_staff(
            c,
            request,
            "team.sessions_revoked",
            obj=e,
            activity="TEAM_UPDATED",
            detail=f"Signed out {e.full_name} everywhere",
            data={"sessions": n},
        )
        return Response({"revoked": n})


class RoleIn(serializers.Serializer):
    name = serializers.CharField(min_length=2, max_length=60)
    baseRole = serializers.ChoiceField(ASSIGNABLE)
    permissions = serializers.ListField(child=serializers.ChoiceField(PERMISSIONS))


def present_role(r: Role) -> dict:
    return {"id": str(r.id), "name": r.name, "baseRole": r.base_role, "permissions": r.permissions}


class RolesView(Api):
    def get(self, request):
        c = need(request, "MANAGE_TEAM")
        return Response(
            {
                "baseRoles": [{"role": k, "permissions": v} for k, v in ROLE_PERMISSIONS.items()],
                "templates": [{"key": k, **v} for k, v in ROLE_TEMPLATES.items()],
                "custom": [present_role(r) for r in Role.objects.filter(merchant=c.merchant).order_by("name")],
            }
        )

    def post(self, request):
        c = need(request, "MANAGE_TEAM")
        merchant_of(c)
        body = validate(RoleIn, request.data)
        perms = sorted(set(body["permissions"]))
        if set(perms) & OWNER_ONLY:
            raise Validation("Settlement accounts and business details stay with the owner.")
        if not set(perms) <= set(ROLE_PERMISSIONS[body["baseRole"]]) | {"VIEW_OWN_TRANSACTIONS"}:
            raise Validation("A custom role can only narrow its base role.")
        _check_grant(c, perms)
        if Role.objects.filter(merchant=c.merchant, name=body["name"]).exists():
            raise Conflict("A role with this name exists.")
        r = Role.objects.create(merchant=c.merchant, name=body["name"], base_role=body["baseRole"], permissions=perms)
        audit.by_staff(c, request, "team.role_created", obj=r, activity="TEAM_UPDATED", detail=f"Created role {r.name}")
        return Response(present_role(r), status=201)


class ActivityView(Api):
    def get(self, request):
        c = need(request, "MANAGE_TEAM")
        qs = AuditLog.objects.filter(merchant=c.merchant).exclude(activity="")
        if eid := request.query_params.get("employeeId"):
            qs = qs.filter(employee_id=eid) if _is_uuid(eid) else qs.none()
        if bid := request.query_params.get("branchId"):
            qs = qs.filter(branch_id=bid) if _is_uuid(bid) else qs.none()
        if not c.employee.business_wide:
            qs = qs.filter(branch__in=c.employee.branches.all())
        return Response([presenters.activity(a) for a in qs.order_by("-at")[:100]])


def _is_uuid(v):
    import uuid

    try:
        uuid.UUID(str(v))
        return True
    except ValueError:
        return False


# ---------- Devices ----------


def visible_devices(c):
    qs = Device.objects.filter(merchant=c.merchant)
    if not c.can("MANAGE_DEVICES"):
        return qs.filter(id=c.device.id) if c.device else qs.none()
    if not c.employee.business_wide:
        from django.db.models import Q

        qs = qs.filter(Q(branch__in=c.employee.branches.all()) | Q(id=getattr(c.device, "id", None)))
    return qs


class DevicesView(Api):
    def get(self, request):
        c = ctx(request)
        merchant_of(c)
        cur = c.device.id if c.device else None
        return Response([presenters.device(d, cur) for d in visible_devices(c).order_by("registered_at")])


class DeviceUpdateIn(serializers.Serializer):
    branchId = serializers.UUIDField(allow_null=True, required=False)
    assignedEmployeeId = serializers.UUIDField(allow_null=True, required=False)
    name = serializers.CharField(max_length=80, required=False)


class DeviceView(Api):
    def patch(self, request, did):
        c = need(request, "MANAGE_DEVICES")
        d = visible_devices(c).filter(id=did).first()
        if d is None:
            raise NotFound()
        body = validate(DeviceUpdateIn, request.data)
        if "branchId" in body:
            if body["branchId"] is None:
                d.branch = None
            else:
                d.branch = _branches(c, [body["branchId"]])[0]
        if "assignedEmployeeId" in body:
            if body["assignedEmployeeId"] is None:
                d.assigned_user = None
            else:
                e = team_qs(c).filter(id=body["assignedEmployeeId"]).first()
                if e is None:
                    raise Validation("Unknown team member")
                d.assigned_user = e.user
        if "name" in body:
            d.name = body["name"]
        d.save()
        audit.by_staff(c, request, "device.updated", obj=d, branch=d.branch)
        return Response(presenters.device(d, c.device.id if c.device else None))


class SoftPosActivateIn(serializers.Serializer):
    attestation = serializers.CharField(min_length=1, max_length=8000)


class DeviceSoftPosView(Api):
    """Registers this phone with the certified SoftPOS partner. The partner decides eligibility."""

    def post(self, request, did):
        c = ctx(request)
        merchant_of(c)
        d = Device.objects.filter(id=did, merchant=c.merchant).first()
        if d is None:
            raise NotFound()
        if c.device is None or d.id != c.device.id:
            need(request, "MANAGE_DEVICES")
        body = validate(SoftPosActivateIn, request.data)
        from apps.providers.softpos import register_device

        register_device(c, d, body["attestation"], request)
        d.refresh_from_db()
        return Response(presenters.device(d, c.device.id if c.device else None))


def touch(e: Employee):
    Employee.objects.filter(pk=e.pk).update(last_active_at=timezone.now())
