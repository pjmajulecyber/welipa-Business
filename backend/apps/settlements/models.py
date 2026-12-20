import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from common.crypto import EncryptedTextField
from common.money import MoneyField


class SettlementAccount(models.Model):
    """Where a provider pays the merchant. Must be verified before it can be primary."""

    class Status(models.TextChoices):
        VERIFIED = "VERIFIED"
        PENDING_VERIFICATION = "PENDING_VERIFICATION"
        REJECTED = "REJECTED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.PROTECT, related_name="settlement_accounts")
    kind = models.CharField(max_length=14)  # BANK | MOBILE_MONEY
    institution = models.CharField(max_length=80)
    account_name = models.CharField(max_length=120)
    account_number = EncryptedTextField()
    account_masked = models.CharField(max_length=20)
    primary = models.BooleanField(default=False)
    status = models.CharField(max_length=22, choices=Status.choices, default=Status.PENDING_VERIFICATION)
    schedule = models.CharField(max_length=8, default="DAILY")
    verified_at = models.DateTimeField(null=True, blank=True)
    verified_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    rejection_reason = models.CharField(max_length=200, null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["merchant"], condition=Q(primary=True), name="one_primary_settlement_account"),
            models.CheckConstraint(condition=~Q(primary=True) | Q(status="VERIFIED"), name="primary_must_be_verified"),
        ]


class Settlement(models.Model):
    """
    A payout batch expected from a provider to the merchant. SETTLED only when the provider's
    settlement report or a finance officer confirms it with the provider's reference.
    """

    class Status(models.TextChoices):
        PENDING = "PENDING"
        PROCESSING = "PROCESSING"
        SETTLED = "SETTLED"
        FAILED = "FAILED"
        ON_HOLD = "ON_HOLD"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reference = models.CharField(max_length=32, unique=True)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.PROTECT, related_name="settlements")
    provider = models.ForeignKey("providers.Provider", null=True, on_delete=models.PROTECT, related_name="+")
    currency = models.CharField(max_length=3)
    period_start = models.DateTimeField()
    period_end = models.DateTimeField()
    gross = MoneyField()
    fees = MoneyField()
    refunds = MoneyField()
    reversals = MoneyField(default=0)
    net = MoneyField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    expected_at = models.DateTimeField()
    settled_at = models.DateTimeField(null=True, blank=True)
    destination = models.ForeignKey(SettlementAccount, null=True, on_delete=models.PROTECT, related_name="settlements")
    destination_institution = models.CharField(max_length=80)
    destination_masked = models.CharField(max_length=20)
    provider_reference = models.CharField(max_length=60, null=True, blank=True)
    payment_count = models.PositiveIntegerField()
    note = models.CharField(max_length=300, null=True, blank=True)
    by_method = models.JSONField(default=list)
    sandbox = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-period_end"]
        constraints = [
            models.CheckConstraint(condition=~Q(status="SETTLED") | Q(provider_reference__isnull=False), name="settled_requires_reference"),
        ]
