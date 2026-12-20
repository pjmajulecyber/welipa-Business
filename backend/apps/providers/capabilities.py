"""
What can actually be offered at the till: merchant approval, branch settings, the employee's
permissions, the device's SoftPOS state and each provider's real availability.
"""

from apps.merchants.models import Branch, Merchant
from apps.risk.services import limits_for

from .registry import KIND, Unavailable, providers_for, resolve

METHODS = ["MOBILE_MONEY", "CARD_SOFTPOS", "QR", "PAYMENT_LINK"]


def _provider_rows(merchant, method, branch):
    rows = []
    any_sandbox = False
    any_live = False
    reasons = []
    for p in providers_for(merchant, method):
        try:
            r = resolve(merchant, p, KIND[method], branch)
            rows.append({"id": p.id, "name": p.label, "available": True, "note": None})
            any_sandbox |= r.sandbox
            any_live |= not r.sandbox
        except Unavailable as u:
            rows.append({"id": p.id, "name": p.label, "available": False, "note": u.note})
            reasons.append(u.reason)
    return rows, any_sandbox, any_live, reasons


def method_availability(c, merchant: Merchant, branch: Branch | None, method: str) -> dict:
    e = c.employee
    perm = "MANAGE_PAYMENT_LINKS" if method == "PAYMENT_LINK" else "ACCEPT_PAYMENTS"
    rows, any_sandbox, any_live, reasons = _provider_rows(merchant, method, branch)
    reason = None
    if not e.can(perm):
        reason = "NO_PERMISSION"
    elif merchant.status not in Merchant.LIVE_STATUSES:
        reason = "KYB_REQUIRED"
    elif merchant.restricted and method in ("CARD_SOFTPOS", "PAYMENT_LINK"):
        reason = "NOT_APPROVED"
    elif branch is None or branch.status != Branch.Status.ACTIVE or method not in branch.enabled_methods or not e.branch_allowed(branch.id):
        reason = "BRANCH_DISABLED"
    elif not any(r["available"] for r in rows):
        reason = (
            "PROVIDER_DOWN"
            if "PROVIDER_DOWN" in reasons
            else ("NOT_APPROVED" if reasons and all(x == "NOT_APPROVED" for x in reasons) else "INTEGRATION_PENDING")
        )
    elif method == "CARD_SOFTPOS" and (c.device is None or c.device.softpos != "ACTIVE"):
        reason = "DEVICE_NOT_ELIGIBLE"
    return {"method": method, "available": reason is None, "reason": reason, "sandbox": any_sandbox and not any_live, "providers": rows}


def capabilities(c, merchant: Merchant, branch: Branch | None) -> dict:
    lim = limits_for(merchant)
    return {
        "branchId": str(branch.id) if branch else None,
        "deviceId": str(c.device.id) if c.device else "",
        "currency": merchant.currency,
        "methods": [method_availability(c, merchant, branch, m) for m in METHODS],
        "limits": {"minAmount": lim["minAmount"], "maxAmount": lim["maxAmount"]},
    }
