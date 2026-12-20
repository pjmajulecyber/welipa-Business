import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from .roles import BUSINESS_WIDE_ROLES, ROLE_PERMISSIONS


class Role(models.Model):
    """A custom role a merchant defines on top of one of the five base roles."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.CASCADE, related_name="roles")
    name = models.CharField(max_length=60)
    base_role = models.CharField(max_length=20)
    permissions = models.JSONField(default=list)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["merchant", "name"], name="role_name_unique")]


class Employee(models.Model):
    """
    A person's membership of one merchant. A phone number belongs to at most one business at a
    time, which keeps every request scoped to exactly one merchant.
    """

    class Status(models.TextChoices):
        INVITED = "INVITED"
        ACTIVE = "ACTIVE"
        SUSPENDED = "SUSPENDED"
        REMOVED = "REMOVED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships")
    # Null only for an owner who signed up but has not created the business yet.
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.CASCADE, related_name="employees")
    role = models.CharField(max_length=20)
    custom_role = models.ForeignKey(Role, null=True, blank=True, on_delete=models.SET_NULL, related_name="employees")
    branches = models.ManyToManyField("merchants.Branch", blank=True, related_name="employees")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.INVITED, db_index=True)
    invited_by = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    invited_at = models.DateTimeField(default=timezone.now)
    last_active_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            # One live membership per person.
            models.UniqueConstraint(fields=["user"], condition=~models.Q(status="REMOVED"), name="one_live_membership"),
        ]

    @property
    def permissions(self) -> list[str]:
        if self.custom_role_id:
            return list(self.custom_role.permissions)
        return list(ROLE_PERMISSIONS.get(self.role, []))

    @property
    def business_wide(self) -> bool:
        return self.role in BUSINESS_WIDE_ROLES

    def can(self, perm: str) -> bool:
        return perm in self.permissions

    @property
    def full_name(self) -> str:
        return f"{self.user.first_name} {self.user.last_name}".strip()

    def branch_ids(self) -> list[str]:
        return [str(b) for b in self.branches.values_list("id", flat=True)]

    def branch_allowed(self, branch_id) -> bool:
        return self.business_wide or self.branches.filter(id=branch_id).exists()


class NotificationSettings(models.Model):
    employee = models.OneToOneField(Employee, on_delete=models.CASCADE, related_name="notification_settings")
    push_enabled = models.BooleanField(default=True)
    payment_success = models.BooleanField(default=True)
    payment_failed = models.BooleanField(default=True)
    settlements = models.BooleanField(default=True)
    reconciliation = models.BooleanField(default=True)
    team = models.BooleanField(default=True)
