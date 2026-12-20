import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class RiskProfile(models.Model):
    class Level(models.TextChoices):
        LOW = "LOW"
        MEDIUM = "MEDIUM"
        HIGH = "HIGH"

    merchant = models.OneToOneField("merchants.Merchant", on_delete=models.CASCADE, related_name="risk_profile")
    level = models.CharField(max_length=6, choices=Level.choices, default=Level.MEDIUM)
    score = models.PositiveSmallIntegerField(default=50)
    daily_limit = models.DecimalField(max_digits=18, decimal_places=2)
    per_payment_max = models.DecimalField(max_digits=18, decimal_places=2, null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class FraudAlert(models.Model):
    class Status(models.TextChoices):
        OPEN = "OPEN"
        ACKNOWLEDGED = "ACKNOWLEDGED"
        CLOSED = "CLOSED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.CASCADE, related_name="fraud_alerts")
    payment = models.ForeignKey("payments.Payment", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    rule = models.CharField(max_length=60)
    severity = models.CharField(max_length=8, default="MEDIUM")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.OPEN)
    detail = models.CharField(max_length=300)
    created_at = models.DateTimeField(default=timezone.now)
    closed_at = models.DateTimeField(null=True, blank=True)
    closed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")


class SanctionsScreening(models.Model):
    """
    Result of screening a merchant, owner or beneficial owner. No screening provider is contracted
    yet: results are recorded by compliance officers (MANUAL) until an adapter exists.
    """

    class Result(models.TextChoices):
        CLEAR = "CLEAR"
        POSSIBLE_MATCH = "POSSIBLE_MATCH"
        MATCH = "MATCH"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.CASCADE, related_name="screenings")
    subject_type = models.CharField(max_length=20)  # MERCHANT | OWNER | BENEFICIAL_OWNER
    subject_name = models.CharField(max_length=160)
    result = models.CharField(max_length=16, choices=Result.choices)
    source = models.CharField(max_length=40, default="MANUAL")
    note = models.CharField(max_length=300, blank=True, default="")
    screened_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    screened_at = models.DateTimeField(default=timezone.now)
