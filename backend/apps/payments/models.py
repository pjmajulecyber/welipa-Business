import uuid

from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from common.crypto import EncryptedTextField
from common.money import MoneyField


class Payment(models.Model):
    """
    One payment intent. SUCCESSFUL only after the backend verified the provider's or acquirer's
    confirmation (database constraint). An acknowledged request is never a payment.
    """

    class Status(models.TextChoices):
        CREATED = "CREATED"
        PENDING = "PENDING"  # request sent to the provider, acknowledged
        AWAITING_AUTHORIZATION = "AWAITING_AUTHORIZATION"  # customer must approve (STK prompt, QR shown)
        PROCESSING = "PROCESSING"  # provider reports a result; WELIPA is verifying it
        SUCCESSFUL = "SUCCESSFUL"
        FAILED = "FAILED"
        UNKNOWN = "UNKNOWN"  # no reliable answer (timeout): query, never re-charge
        RECONCILING = "RECONCILING"  # unresolved for too long or contradictory: finance investigates
        CANCELLED = "CANCELLED"
        EXPIRED = "EXPIRED"
        REVERSAL_PENDING = "REVERSAL_PENDING"
        REVERSED = "REVERSED"

    class Method(models.TextChoices):
        MOBILE_MONEY = "MOBILE_MONEY"
        CARD_SOFTPOS = "CARD_SOFTPOS"
        QR = "QR"
        PAYMENT_LINK = "PAYMENT_LINK"

    class Settlement(models.TextChoices):
        NOT_APPLICABLE = "NOT_APPLICABLE"
        UNSETTLED = "UNSETTLED"
        PENDING = "PENDING"
        PROCESSING = "PROCESSING"
        SETTLED = "SETTLED"
        FAILED = "FAILED"
        ON_HOLD = "ON_HOLD"

    UNRESOLVED = [Status.CREATED, Status.PENDING, Status.AWAITING_AUTHORIZATION, Status.PROCESSING, Status.UNKNOWN, Status.RECONCILING]
    SUCCESS_LIKE = [Status.SUCCESSFUL, Status.REVERSAL_PENDING]
    FINAL_FAILED = [Status.FAILED, Status.CANCELLED, Status.EXPIRED]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reference = models.CharField(max_length=32, unique=True)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.PROTECT, related_name="payments")
    branch = models.ForeignKey("merchants.Branch", on_delete=models.PROTECT, related_name="payments")
    cashier = models.ForeignKey("team.Employee", on_delete=models.PROTECT, related_name="payments")
    device = models.ForeignKey("accounts.Device", null=True, blank=True, on_delete=models.SET_NULL, related_name="payments")
    sale = models.ForeignKey("sales.Sale", null=True, blank=True, on_delete=models.PROTECT, related_name="payments")
    link = models.ForeignKey("payments.PaymentLink", null=True, blank=True, on_delete=models.PROTECT, related_name="payments")
    method = models.CharField(max_length=16, choices=Method.choices)
    provider = models.ForeignKey("providers.Provider", null=True, blank=True, on_delete=models.PROTECT, related_name="payments")
    provider_config = models.ForeignKey(
        "providers.MerchantProviderConfig", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    amount = MoneyField()
    currency = models.CharField(max_length=3)
    # Fees are quoted at creation and never changed afterwards.
    fee = MoneyField(default=0)
    provider_fee = MoneyField(default=0)
    welipa_fee = MoneyField(default=0)
    net = MoneyField(default=0)
    fee_snapshot = models.JSONField(default=dict)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.CREATED, db_index=True)
    description = models.CharField(max_length=140, null=True, blank=True)
    customer_name = models.CharField(max_length=80, null=True, blank=True)
    customer_phone = EncryptedTextField(null=True, blank=True)
    customer_phone_hash = models.CharField(max_length=64, blank=True, default="", db_index=True)
    customer_phone_masked = models.CharField(max_length=24, null=True, blank=True)
    card_scheme = models.CharField(max_length=12, null=True, blank=True)
    card_last4 = models.CharField(max_length=4, null=True, blank=True)
    provider_request_id = models.CharField(max_length=80, null=True, blank=True, unique=True)  # e.g. Daraja CheckoutRequestID
    merchant_request_id = models.CharField(max_length=80, null=True, blank=True)
    provider_reference = models.CharField(max_length=60, null=True, blank=True)  # e.g. M-Pesa receipt number
    acquirer_reference = models.CharField(max_length=60, null=True, blank=True)  # card authorisation code
    verified = models.BooleanField(default=False)
    verified_at = models.DateTimeField(null=True, blank=True)
    verification_source = models.CharField(max_length=20, null=True, blank=True)
    failure_code = models.CharField(max_length=40, null=True, blank=True)
    failure_reason = models.CharField(max_length=300, null=True, blank=True)
    qr_payload = models.TextField(null=True, blank=True)
    qr_scheme = models.CharField(max_length=8, null=True, blank=True)
    softpos_session = models.CharField(max_length=120, null=True, blank=True)
    callback_token_hash = models.CharField(max_length=64, blank=True, default="")
    refunded_amount = MoneyField(default=0)
    settlement_status = models.CharField(max_length=16, choices=Settlement.choices, default=Settlement.NOT_APPLICABLE)
    settlement = models.ForeignKey("settlements.Settlement", null=True, blank=True, on_delete=models.PROTECT, related_name="payments")
    sandbox = models.BooleanField(default=False)
    sandbox_hint = models.CharField(max_length=8, blank=True, default="")
    expires_at = models.DateTimeField(null=True, blank=True)
    next_check_at = models.DateTimeField(null=True, blank=True, db_index=True)
    check_count = models.PositiveIntegerField(default=0)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=["merchant", "-created_at"]),
            models.Index(fields=["merchant", "branch", "-created_at"]),
            models.Index(fields=["status", "next_check_at"]),
        ]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="payment_amount_positive"),
            models.CheckConstraint(
                condition=Q(refunded_amount__gte=0) & Q(refunded_amount__lte=F("amount")), name="payment_refund_within_amount"
            ),
            # Paid means verified.
            models.CheckConstraint(condition=~Q(status="SUCCESSFUL") | Q(verified=True), name="successful_requires_verification"),
            models.CheckConstraint(condition=Q(fee__gte=0) & Q(fee__lte=F("amount")), name="payment_fee_within_amount"),
            models.UniqueConstraint(
                fields=["provider", "provider_reference"], condition=Q(provider_reference__isnull=False), name="unique_provider_reference"
            ),
        ]

    def __str__(self):
        return self.reference

    @property
    def remaining_refundable(self):
        return self.amount - self.refunded_amount


class PaymentEvent(models.Model):
    """Timeline of a payment. Append-only."""

    id = models.BigAutoField(primary_key=True)
    payment = models.ForeignKey(Payment, on_delete=models.CASCADE, related_name="events")
    status = models.CharField(max_length=24)
    source = models.CharField(max_length=10)  # WELIPA | PROVIDER | ACQUIRER | CASHIER | SYSTEM
    note = models.CharField(max_length=300, null=True, blank=True)
    at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["at", "id"]


class ProviderEvent(models.Model):
    """Every callback/result received from a provider, stored before processing. Deduplicated."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    provider = models.ForeignKey("providers.Provider", null=True, on_delete=models.PROTECT, related_name="events")
    kind = models.CharField(max_length=30)
    dedupe_key = models.CharField(max_length=160, unique=True)
    payment = models.ForeignKey(Payment, null=True, blank=True, on_delete=models.SET_NULL, related_name="provider_events")
    payload = models.JSONField(default=dict)
    source_ip = models.GenericIPAddressField(null=True, blank=True)
    authentic = models.BooleanField(default=False)
    received_at = models.DateTimeField(default=timezone.now)
    processed_at = models.DateTimeField(null=True, blank=True)
    outcome = models.CharField(max_length=200, blank=True, default="")
    duplicates = models.PositiveIntegerField(default=0)


class IdempotencyRecord(models.Model):
    """One intent = one payment: the same key with the same body replays; a different body is CONFLICT."""

    id = models.BigAutoField(primary_key=True)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.CASCADE, related_name="+")
    scope = models.CharField(max_length=60)
    key = models.CharField(max_length=100)
    fingerprint = models.CharField(max_length=64)
    resource_id = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["merchant", "scope", "key"], name="idempotency_unique")]


class Refund(models.Model):
    """
    A refund request. Completed only when the provider confirms it (provider reference). The
    record itself never moves money.
    """

    class Status(models.TextChoices):
        REQUESTED = "REQUESTED"
        PROCESSING = "PROCESSING"
        COMPLETED = "COMPLETED"
        FAILED = "FAILED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name="refunds")
    amount = MoneyField()
    currency = models.CharField(max_length=3)
    reason = models.CharField(max_length=200)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.REQUESTED)
    requested_by = models.ForeignKey("team.Employee", on_delete=models.PROTECT, related_name="+")
    approved_by = models.ForeignKey("team.Employee", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    provider_reference = models.CharField(max_length=60, null=True, blank=True)
    failure_reason = models.CharField(max_length=300, null=True, blank=True)
    sandbox = models.BooleanField(default=False)
    due_at = models.DateTimeField(null=True, blank=True)
    # The payout batch that deducted this refund (refunds after a payment was settled go in a later batch).
    settlement = models.ForeignKey(
        "settlements.Settlement", null=True, blank=True, on_delete=models.PROTECT, related_name="refunds_deducted"
    )
    created_at = models.DateTimeField(default=timezone.now)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="refund_amount_positive")]


class PaymentLink(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE"
        PAID = "PAID"
        EXPIRED = "EXPIRED"
        CANCELLED = "CANCELLED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.CharField(max_length=16, unique=True)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.PROTECT, related_name="payment_links")
    branch = models.ForeignKey("merchants.Branch", on_delete=models.PROTECT, related_name="payment_links")
    amount = MoneyField()
    currency = models.CharField(max_length=3)
    description = models.CharField(max_length=140)
    customer_name = models.CharField(max_length=80, null=True, blank=True)
    customer_phone_masked = models.CharField(max_length=24, null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE)
    allowed_methods = models.JSONField(default=list)
    sandbox = models.BooleanField(default=False)
    expires_at = models.DateTimeField()
    created_by = models.ForeignKey("team.Employee", on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="link_amount_positive")]
