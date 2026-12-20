"""
Double-entry ledger (agency model). WELIPA does not hold merchant funds: the accounts record
what providers owe for collected payments, what is owed onward to each merchant, and fees.

  PROVIDER_CLEARING   asset      money collected and held at the provider/acquirer
  MERCHANT_PAYABLE    liability  owed to the merchant until the provider settles it
  PROVIDER_FEES       liability  provider fees netted at settlement
  WELIPA_FEE_REVENUE  revenue    WELIPA's fee

Posted journals are immutable (database triggers refuse UPDATE/DELETE) and every journal must
balance (a deferred constraint trigger checks debits = credits at commit). Corrections are new
journals: reversals or adjustments.
"""

import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from common.money import MoneyField


class LedgerAccount(models.Model):
    class Type(models.TextChoices):
        ASSET = "ASSET"
        LIABILITY = "LIABILITY"
        REVENUE = "REVENUE"
        EXPENSE = "EXPENSE"

    CODES = {
        "PROVIDER_CLEARING": Type.ASSET,
        "MERCHANT_PAYABLE": Type.LIABILITY,
        "PROVIDER_FEES": Type.LIABILITY,
        "WELIPA_FEE_REVENUE": Type.REVENUE,
        "ADJUSTMENTS": Type.EXPENSE,
    }

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=30)
    type = models.CharField(max_length=10, choices=Type.choices)
    currency = models.CharField(max_length=3)
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.PROTECT, related_name="ledger_accounts")
    provider = models.ForeignKey("providers.Provider", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    sandbox = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["code", "currency", "merchant", "provider", "sandbox"], name="ledger_account_unique", nulls_distinct=False
            ),
        ]


class Journal(models.Model):
    class Kind(models.TextChoices):
        PAYMENT_CAPTURE = "PAYMENT_CAPTURE"
        REFUND = "REFUND"
        SETTLEMENT = "SETTLEMENT"
        REVERSAL = "REVERSAL"
        ADJUSTMENT = "ADJUSTMENT"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reference = models.CharField(max_length=80, unique=True, help_text="Idempotency: one journal per business event")
    kind = models.CharField(max_length=20, choices=Kind.choices)
    currency = models.CharField(max_length=3)
    merchant = models.ForeignKey("merchants.Merchant", null=True, on_delete=models.PROTECT, related_name="+")
    payment = models.ForeignKey("payments.Payment", null=True, blank=True, on_delete=models.PROTECT, related_name="journals")
    refund = models.ForeignKey("payments.Refund", null=True, blank=True, on_delete=models.PROTECT, related_name="journals")
    settlement = models.ForeignKey("settlements.Settlement", null=True, blank=True, on_delete=models.PROTECT, related_name="journals")
    reverses = models.OneToOneField("self", null=True, blank=True, on_delete=models.PROTECT, related_name="reversed_by")
    memo = models.CharField(max_length=300, blank=True, default="")
    sandbox = models.BooleanField(default=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    posted_at = models.DateTimeField(default=timezone.now)


class Entry(models.Model):
    class Side(models.TextChoices):
        DEBIT = "DEBIT"
        CREDIT = "CREDIT"

    id = models.BigAutoField(primary_key=True)
    journal = models.ForeignKey(Journal, on_delete=models.PROTECT, related_name="entries")
    account = models.ForeignKey(LedgerAccount, on_delete=models.PROTECT, related_name="entries")
    side = models.CharField(max_length=6, choices=Side.choices)
    amount = MoneyField()

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(amount__gt=0), name="entry_amount_positive")]
