from common.timeutil import iso

from .models import Employee


def employee(e: Employee) -> dict:
    u = e.user
    return {
        "id": str(e.id),
        "firstName": u.first_name,
        "lastName": u.last_name,
        "phone": u.phone,
        "email": u.email,
        "role": e.role,
        "customRole": {"id": str(e.custom_role_id), "name": e.custom_role.name} if e.custom_role_id else None,
        "branchIds": [] if e.business_wide else e.branch_ids(),
        "status": e.status,
        "permissions": e.permissions,
        "deviceIds": [str(d) for d in u.devices.filter(merchant_id=e.merchant_id).values_list("id", flat=True)] if e.merchant_id else [],
        "invitedAt": iso(e.invited_at),
        "lastActiveAt": iso(e.last_active_at),
    }


def device(d, current_device_id=None) -> dict:
    return {
        "id": str(d.id),
        "name": d.name,
        "model": d.model,
        "platform": d.platform,
        "branchId": str(d.branch_id) if d.branch_id else None,
        "assignedEmployeeId": _assigned_employee_id(d),
        "softpos": d.softpos,
        "softposReason": d.softpos_reason,
        "registeredAt": iso(d.registered_at),
        "lastSeenAt": iso(d.last_seen_at),
        "current": current_device_id is not None and str(d.id) == str(current_device_id),
    }


def _assigned_employee_id(d):
    if not d.assigned_user_id or not d.merchant_id:
        return None
    e = Employee.objects.filter(user_id=d.assigned_user_id, merchant_id=d.merchant_id).exclude(status=Employee.Status.REMOVED).first()
    return str(e.id) if e else None


def activity(a) -> dict:
    return {
        "id": str(a.id),
        "employeeId": str(a.employee_id) if a.employee_id else "",
        "action": a.activity,
        "detail": a.detail,
        "branchId": str(a.branch_id) if a.branch_id else None,
        "deviceName": a.device_name,
        "at": iso(a.at),
    }
