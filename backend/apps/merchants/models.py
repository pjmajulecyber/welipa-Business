import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from common.crypto import EncryptedTextField


class Merchant(models.Model):
    """
    A business using Welipa Business. Live collection needs status APPROVED or ACTIVE (and not
    restricted for the method); every payment belongs to one merchant and one branch.
    """

    class Status(models.TextChoices):
        REGISTERED = "REGISTERED"
        PENDING_VERIFICATION = "PENDING_VERIFICATION"
        UNDER_REVIEW = "UNDER_REVIEW"
        APPROVED = "APPROVED"
        ACTIVE = "ACTIVE"
        REJECTED = "REJECTED"
        SUSPENDED = "SUSPENDED"
        CLOSED = "CLOSED"

    class Category(models.TextChoices):
        RETAIL = "RETAIL"
        RESTAURANT = "RESTAURANT"
        SUPERMARKET = "SUPERMARKET"
        PHARMACY = "PHARMACY"
        HOTEL = "HOTEL"
        ECOMMERCE = "ECOMMERCE"
        SERVICES = "SERVICES"
        OTHER = "OTHER"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant_code = models.CharField(max_length=16, unique=True, help_text="Human Merchant ID, e.g. WBM-7KQ4M2")
    legal_name = models.CharField(max_length=160)
    trading_name = models.CharField(max_length=160)
    registration_number = models.CharField(max_length=60, null=True, blank=True)
    tax_id = models.CharField(max_length=40, null=True, blank=True)
    category = models.CharField(max_length=20, choices=Category.choices)
    country = models.ForeignKey("markets.Country", on_delete=models.PROTECT)
    currency = models.CharField(max_length=3)
    time_zone = models.CharField(max_length=60)
    address = models.CharField(max_length=200)
    city = models.CharField(max_length=80)
    contact_phone = models.CharField(max_length=16)
    contact_email = models.EmailField(null=True, blank=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="owned_merchants")
    owner_name = models.CharField(max_length=160)
    registration_date = models.DateField(default=timezone.localdate)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.REGISTERED, db_index=True)
    # Approved but limited (e.g. no card or links) after a risk or compliance decision.
    restricted = models.BooleanField(default=False)
    status_note = models.CharField(max_length=300, null=True, blank=True, help_text="Reason shown to the merchant")
    submitted_at = models.DateTimeField(null=True, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    LIVE_STATUSES = {Status.APPROVED, Status.ACTIVE}

    def __str__(self):
        return f"{self.trading_name} ({self.merchant_code})"

    @property
    def is_approved(self) -> bool:
        return self.status in self.LIVE_STATUSES


class MerchantStatusEvent(models.Model):
    """Append-only history of every status decision (who, when, why)."""

    merchant = models.ForeignKey(Merchant, on_delete=models.CASCADE, related_name="status_events")
    from_status = models.CharField(max_length=24)
    to_status = models.CharField(max_length=24)
    restricted = models.BooleanField(default=False)
    reason = models.CharField(max_length=300, blank=True, default="")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["at"]


class BeneficialOwner(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey(Merchant, on_delete=models.CASCADE, related_name="beneficial_owners")
    full_name = models.CharField(max_length=160)
    id_number = EncryptedTextField(null=True, blank=True)
    nationality = models.CharField(max_length=2, blank=True, default="")
    ownership_percent = models.DecimalField(max_digits=5, decimal_places=2)
    is_pep = models.BooleanField(default=False, help_text="Politically exposed person")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(ownership_percent__gt=0, ownership_percent__lte=100), name="bo_percent_range")
        ]


class KybDocument(models.Model):
    class Type(models.TextChoices):
        CERTIFICATE_OF_INCORPORATION = "CERTIFICATE_OF_INCORPORATION"
        BUSINESS_PERMIT = "BUSINESS_PERMIT"
        TAX_CERTIFICATE = "TAX_CERTIFICATE"
        OWNER_ID = "OWNER_ID"
        PROOF_OF_ADDRESS = "PROOF_OF_ADDRESS"

    class Status(models.TextChoices):
        MISSING = "MISSING"
        SUBMITTED = "SUBMITTED"
        ACCEPTED = "ACCEPTED"
        REJECTED = "REJECTED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey(Merchant, on_delete=models.CASCADE, related_name="kyb_documents")
    type = models.CharField(max_length=40, choices=Type.choices)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.MISSING)
    note = models.CharField(max_length=300, null=True, blank=True)
    file = models.FileField(upload_to="kyb/%Y/%m/", null=True, blank=True)
    source_uri = models.CharField(max_length=500, blank=True, default="", help_text="Reference sent by the app when no file was attached")
    file_name = models.CharField(max_length=200, null=True, blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["merchant", "type"], name="kyb_doc_unique_type")]


class KybRequest(models.Model):
    """Additional information requested by WELIPA compliance."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey(Merchant, on_delete=models.CASCADE, related_name="kyb_requests")
    message = models.CharField(max_length=500)
    answer = models.TextField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    answered_at = models.DateTimeField(null=True, blank=True)


class Branch(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE"
        INACTIVE = "INACTIVE"
        SUSPENDED = "SUSPENDED"

    METHODS = ["MOBILE_MONEY", "CARD_SOFTPOS", "QR", "PAYMENT_LINK"]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey(Merchant, on_delete=models.CASCADE, related_name="branches")
    name = models.CharField(max_length=120)
    code = models.CharField(max_length=12)
    address = models.CharField(max_length=200)
    city = models.CharField(max_length=80)
    country = models.CharField(max_length=2)
    currency = models.CharField(max_length=3)
    phone = models.CharField(max_length=16, null=True, blank=True)
    manager = models.ForeignKey("team.Employee", null=True, blank=True, on_delete=models.SET_NULL, related_name="managed_branches")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE)
    enabled_methods = models.JSONField(default=list)
    till_label = models.CharField(max_length=40, null=True, blank=True, help_text="Masked collection identifier, e.g. an M-Pesa till")
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["merchant", "code"], name="branch_code_unique")]
        ordering = ["created_at"]

    def __str__(self):
        return self.name
