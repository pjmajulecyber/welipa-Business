import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from common.money import MoneyField


class Dispute(models.Model):
    """A customer or scheme dispute (chargeback) about a payment. Recording it moves no money."""

    class Status(models.TextChoices):
        OPEN = "OPEN"
        EVIDENCE_REQUIRED = "EVIDENCE_REQUIRED"
        UNDER_REVIEW = "UNDER_REVIEW"
        WON = "WON"
        LOST = "LOST"
        CLOSED = "CLOSED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reference = models.CharField(max_length=32, unique=True)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.PROTECT, related_name="disputes")
    payment = models.ForeignKey("payments.Payment", on_delete=models.PROTECT, related_name="disputes")
    amount = MoneyField()
    currency = models.CharField(max_length=3)
    reason = models.CharField(max_length=200)
    source = models.CharField(max_length=20, default="CUSTOMER")  # CUSTOMER | PROVIDER | SCHEME
    provider_case_reference = models.CharField(max_length=60, null=True, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)
    assigned_to = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    evidence_due_at = models.DateTimeField(null=True, blank=True)
    resolution = models.CharField(max_length=500, null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    resolved_at = models.DateTimeField(null=True, blank=True)


class DisputeEvidence(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    dispute = models.ForeignKey(Dispute, on_delete=models.CASCADE, related_name="evidence")
    kind = models.CharField(max_length=30)  # RECEIPT | DELIVERY_PROOF | COMMUNICATION | OTHER
    description = models.CharField(max_length=500)
    file = models.FileField(upload_to="disputes/%Y/%m/", null=True, blank=True)
    submitted_by_employee = models.ForeignKey("team.Employee", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    submitted_by_user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    at = models.DateTimeField(default=timezone.now)


class DisputeNote(models.Model):
    id = models.BigAutoField(primary_key=True)
    dispute = models.ForeignKey(Dispute, on_delete=models.CASCADE, related_name="notes")
    author = models.CharField(max_length=160)
    note = models.CharField(max_length=1000)
    internal = models.BooleanField(default=True)
    at = models.DateTimeField(default=timezone.now)
