import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from common.money import MoneyField


class StatementImport(models.Model):
    """A provider statement, acquirer report or settlement report loaded for matching."""

    class Source(models.TextChoices):
        PROVIDER = "PROVIDER"
        ACQUIRER = "ACQUIRER"
        SETTLEMENT = "SETTLEMENT"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    provider = models.ForeignKey("providers.Provider", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    source = models.CharField(max_length=12, choices=Source.choices)
    name = models.CharField(max_length=120)
    period_start = models.DateTimeField()
    period_end = models.DateTimeField()
    file_name = models.CharField(max_length=200, blank=True, default="")
    record_count = models.PositiveIntegerField(default=0)
    imported_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    imported_at = models.DateTimeField(default=timezone.now)


class StatementLine(models.Model):
    id = models.BigAutoField(primary_key=True)
    statement = models.ForeignKey(StatementImport, on_delete=models.CASCADE, related_name="lines")
    reference = models.CharField(max_length=80, db_index=True)
    kind = models.CharField(max_length=12, default="PAYMENT")  # PAYMENT | REFUND | REVERSAL | SETTLEMENT
    amount = MoneyField()
    currency = models.CharField(max_length=3)
    status = models.CharField(max_length=30, default="COMPLETED")
    occurred_at = models.DateTimeField()
    raw = models.JSONField(default=dict)
    matched_payment = models.ForeignKey("payments.Payment", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    matched_settlement = models.ForeignKey("settlements.Settlement", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")


class ReconRun(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    started_at = models.DateTimeField(default=timezone.now)
    finished_at = models.DateTimeField(null=True, blank=True)
    total_records = models.PositiveIntegerField(default=0)
    matched = models.PositiveIntegerField(default=0)
    exceptions_found = models.PositiveIntegerField(default=0)


class ReconException(models.Model):
    TYPES = [
        "UNMATCHED_WELIPA",
        "UNMATCHED_PROVIDER",
        "DUPLICATE",
        "MISSING_CONFIRMATION",
        "AMOUNT_MISMATCH",
        "SETTLEMENT_DISCREPANCY",
        "REVERSAL",
        "REFUND_DISCREPANCY",
    ]

    class Status(models.TextChoices):
        OPEN = "OPEN"
        INVESTIGATING = "INVESTIGATING"
        RESOLVED = "RESOLVED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.PROTECT, related_name="recon_exceptions")
    type = models.CharField(max_length=24)
    status = models.CharField(max_length=14, choices=Status.choices, default=Status.OPEN)
    currency = models.CharField(max_length=3)
    detected_at = models.DateTimeField(default=timezone.now)
    payment = models.ForeignKey("payments.Payment", null=True, blank=True, on_delete=models.PROTECT, related_name="recon_exceptions")
    settlement = models.ForeignKey(
        "settlements.Settlement", null=True, blank=True, on_delete=models.PROTECT, related_name="recon_exceptions"
    )
    branch = models.ForeignKey("merchants.Branch", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    welipa_record = models.JSONField(null=True, blank=True)
    external_record = models.JSONField(null=True, blank=True)
    difference = MoneyField(null=True, blank=True)
    summary = models.CharField(max_length=300)
    dedupe_key = models.CharField(max_length=160, unique=True)
    resolution_code = models.CharField(max_length=30, null=True, blank=True)
    resolution_note = models.CharField(max_length=500, null=True, blank=True)
    resolved_by_name = models.CharField(max_length=160, null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    assigned_to = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-detected_at"]


class ReconAuditEntry(models.Model):
    """Append-only trail of every action on an exception (database trigger refuses edits)."""

    id = models.BigAutoField(primary_key=True)
    exception = models.ForeignKey(ReconException, on_delete=models.PROTECT, related_name="audit")
    at = models.DateTimeField(default=timezone.now)
    actor_name = models.CharField(max_length=160)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    action = models.CharField(max_length=16)
    note = models.CharField(max_length=500, null=True, blank=True)

    class Meta:
        ordering = ["at", "id"]
