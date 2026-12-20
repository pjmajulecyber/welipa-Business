from django.db.models import Q

from apps.team.models import Employee, NotificationSettings

# Which setting switches each kind off (SECURITY and VERIFICATION cannot be switched off).
_SETTING = {
    "PAYMENT_SUCCESS": "payment_success",
    "PAYMENT_FAILED": "payment_failed",
    "PAYMENT_PENDING": "payment_failed",
    "REFUND": "payment_success",
    "SETTLEMENT": "settlements",
    "RECONCILIATION": "reconciliation",
    "TEAM": "team",
    "BRANCH": "team",
}


def _wants(e: Employee, kind: str) -> bool:
    field = _SETTING.get(kind)
    if not field:
        return True
    ns = NotificationSettings.objects.filter(employee=e).first()
    return ns is None or getattr(ns, field)


def notify_employee(e: Employee, kind: str, title: str, body: str, target: tuple[str, str] | None = None):
    from .models import Notification

    if not _wants(e, kind):
        return None
    return Notification.objects.create(
        employee=e,
        merchant_id=e.merchant_id,
        kind=kind,
        title=title[:120],
        body=body[:400],
        target_type=target[0] if target else "",
        target_id=str(target[1]) if target else "",
    )


def notify(merchant, kind: str, title: str, body: str, *, target=None, permission: str | None = None, branch_id=None, also=None):
    """
    Fan out to active staff of this merchant who hold `permission` (and can see `branch_id`),
    plus `also` (e.g. the cashier who took the payment).
    """
    staff = Employee.objects.filter(merchant=merchant, status=Employee.Status.ACTIVE).select_related("custom_role")
    sent = set()
    for e in staff:
        ok = permission is None or e.can(permission)
        if ok and branch_id is not None and not e.business_wide:
            ok = e.branches.filter(id=branch_id).exists()
        if ok or (also is not None and e.id == also.id):
            notify_employee(e, kind, title, body, target)
            sent.add(e.id)
    return sent


def notify_owner(merchant, kind, title, body, target=None):
    for e in Employee.objects.filter(merchant=merchant, role="OWNER").filter(~Q(status="REMOVED")):
        notify_employee(e, kind, title, body, target)
