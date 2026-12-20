import uuid

from django.db import models
from django.utils import timezone

from common.money import MoneyField


class FeeRule(models.Model):
    """
    A fee charged to the merchant on a payment. The most specific active rule per party wins
    (merchant > provider > method > country). Rules are versioned by effective dates and never
    edited after use: the quote is copied onto each payment, so history never changes.
    """

    class Party(models.TextChoices):
        PROVIDER = "PROVIDER"  # charged by the provider/acquirer
        WELIPA = "WELIPA"  # WELIPA's own fee

    class Kind(models.TextChoices):
        PERCENT = "PERCENT"
        FIXED = "FIXED"
        PERCENT_PLUS_FIXED = "PERCENT_PLUS_FIXED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120)
    party = models.CharField(max_length=10, choices=Party.choices)
    kind = models.CharField(max_length=20, choices=Kind.choices)
    rate = models.DecimalField(max_digits=9, decimal_places=6, default=0, help_text="0.0055 = 0.55%")
    fixed = MoneyField(default=0)
    min_fee = MoneyField(null=True, blank=True)
    max_fee = MoneyField(null=True, blank=True)
    country = models.ForeignKey("markets.Country", null=True, blank=True, on_delete=models.PROTECT)
    currency = models.CharField(max_length=3, blank=True, default="")
    method = models.CharField(max_length=16, blank=True, default="")
    provider = models.ForeignKey("providers.Provider", null=True, blank=True, on_delete=models.PROTECT)
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.PROTECT, related_name="fee_rules")
    # Amount band of the payment and monthly-volume tier of the merchant.
    min_amount = MoneyField(null=True, blank=True)
    max_amount = MoneyField(null=True, blank=True)
    volume_from = MoneyField(null=True, blank=True)
    volume_to = MoneyField(null=True, blank=True)
    effective_from = models.DateTimeField(default=timezone.now)
    effective_to = models.DateTimeField(null=True, blank=True)
    active = models.BooleanField(default=True)
    placeholder = models.BooleanField(default=False, help_text="Not from a signed commercial agreement")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(rate__gte=0, fixed__gte=0), name="fee_non_negative")]


class SubscriptionPlan(models.Model):
    code = models.SlugField(primary_key=True, max_length=40)
    name = models.CharField(max_length=80)
    country = models.ForeignKey("markets.Country", on_delete=models.PROTECT)
    currency = models.CharField(max_length=3)
    monthly_fee = MoneyField()
    active = models.BooleanField(default=True)


class MerchantSubscription(models.Model):
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.CASCADE, related_name="subscriptions")
    plan = models.ForeignKey(SubscriptionPlan, on_delete=models.PROTECT)
    started_at = models.DateTimeField(default=timezone.now)
    ended_at = models.DateTimeField(null=True, blank=True)
