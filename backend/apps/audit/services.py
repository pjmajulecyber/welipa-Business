from common.logging import get_request_id as current_request_id

from .models import AuditLog

# Never written to the audit trail.
_SECRET_KEYS = {"password", "pin", "code", "otp", "accountNumber", "account_number", "consumerSecret", "passkey", "token", "refreshToken"}


def _clean(data: dict | None) -> dict:
    if not data:
        return {}
    return {k: ("[redacted]" if k in _SECRET_KEYS else v) for k, v in data.items()}


def client_ip(request) -> str | None:
    if request is None:
        return None
    return request.META.get("REMOTE_ADDR")


def record(
    action: str,
    *,
    request=None,
    actor_type: str = AuditLog.Actor.SYSTEM,
    user=None,
    employee=None,
    merchant=None,
    obj=None,
    activity: str = "",
    detail: str | None = None,
    branch=None,
    data: dict | None = None,
) -> AuditLog:
    device = getattr(getattr(request, "auth", None), "device", None) if request is not None else None
    return AuditLog.objects.create(
        action=action,
        actor_type=actor_type,
        actor_user=user,
        employee=employee,
        merchant=merchant,
        object_type=type(obj).__name__ if obj is not None else "",
        object_id=str(getattr(obj, "pk", "")) if obj is not None else "",
        activity=activity,
        detail=(detail or None) and detail[:300],
        branch=branch,
        device_name=getattr(device, "name", None),
        ip=client_ip(request),
        request_id=current_request_id() or "",
        data=_clean(data),
    )


def by_staff(c, request, action: str, *, obj=None, activity: str = "", detail: str | None = None, branch=None, data=None):
    """Audit an action taken by merchant staff (c is common.api.Ctx)."""
    return record(
        action,
        request=request,
        actor_type=AuditLog.Actor.MERCHANT_USER,
        user=c.user,
        employee=c.employee,
        merchant=c.merchant,
        obj=obj,
        activity=activity,
        detail=detail,
        branch=branch,
        data=data,
    )
