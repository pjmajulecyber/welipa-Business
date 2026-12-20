import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

ADMIN_PERMISSIONS = [
    "VIEW_DASHBOARD",
    "MANAGE_MERCHANTS",  # KYC review, approve, reject, suspend
    "MANAGE_PAYMENTS",  # search, investigations, refunds, disputes
    "MANAGE_FINANCE",  # ledger, reconciliation, settlements, fees
    "MANAGE_PROVIDERS",  # registry, merchant credentials, callback health
    "MANAGE_SECURITY",  # admin users, access logs, incidents
]

ADMIN_ROLES = {
    "SUPERADMIN": ADMIN_PERMISSIONS,
    "COMPLIANCE": ["VIEW_DASHBOARD", "MANAGE_MERCHANTS"],
    "OPERATIONS": ["VIEW_DASHBOARD", "MANAGE_PAYMENTS", "MANAGE_PROVIDERS"],
    "FINANCE": ["VIEW_DASHBOARD", "MANAGE_FINANCE", "MANAGE_PAYMENTS"],
    "SECURITY": ["VIEW_DASHBOARD", "MANAGE_SECURITY"],
    "SUPPORT": ["VIEW_DASHBOARD"],
}


class AdminProfile(models.Model):
    """A WELIPA staff member. Admin sign-in needs password + TOTP (MFA) every time."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="admin_profile")
    roles = models.JSONField(default=list)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)

    @property
    def permissions(self) -> set[str]:
        out = set()
        for r in self.roles:
            out |= set(ADMIN_ROLES.get(r, []))
        return out


class AdminChallenge(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    used_at = models.DateTimeField(null=True, blank=True)


class SecurityIncident(models.Model):
    class Severity(models.TextChoices):
        LOW = "LOW"
        MEDIUM = "MEDIUM"
        HIGH = "HIGH"
        CRITICAL = "CRITICAL"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=160)
    severity = models.CharField(max_length=8, choices=Severity.choices)
    status = models.CharField(max_length=12, default="OPEN")  # OPEN | CONTAINED | RESOLVED
    description = models.TextField()
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reported_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    resolved_at = models.DateTimeField(null=True, blank=True)
