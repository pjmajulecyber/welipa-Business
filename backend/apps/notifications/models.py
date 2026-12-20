import uuid

from django.db import models
from django.utils import timezone


class Notification(models.Model):
    """One in-app notice for one employee. Success notices exist only for verified payments."""

    KINDS = [
        "PAYMENT_SUCCESS",
        "PAYMENT_FAILED",
        "PAYMENT_PENDING",
        "REFUND",
        "SETTLEMENT",
        "BRANCH",
        "TEAM",
        "SECURITY",
        "RECONCILIATION",
        "VERIFICATION",
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    employee = models.ForeignKey("team.Employee", on_delete=models.CASCADE, related_name="notifications")
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    kind = models.CharField(max_length=20)
    title = models.CharField(max_length=120)
    body = models.CharField(max_length=400)
    target_type = models.CharField(max_length=12, blank=True, default="")
    target_id = models.CharField(max_length=64, blank=True, default="")
    at = models.DateTimeField(default=timezone.now)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-at"]
        indexes = [models.Index(fields=["employee", "-at"])]


class OutboundMessage(models.Model):
    """SMS/e-mail queued for delivery (OTP excluded: never stored). Status tracks the gateway."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    channel = models.CharField(max_length=8)  # SMS | EMAIL
    to = models.CharField(max_length=200)
    subject = models.CharField(max_length=200, blank=True, default="")
    body = models.TextField()
    status = models.CharField(max_length=12, default="QUEUED")  # QUEUED | SENT | FAILED | NOT_CONFIGURED
    created_at = models.DateTimeField(default=timezone.now)
    sent_at = models.DateTimeField(null=True, blank=True)
