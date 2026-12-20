import uuid

from django.db import models
from django.utils import timezone

from common.crypto import EncryptedTextField


class Provider(models.Model):
    """
    A payment provider, acquirer, card scheme or bank in the registry. A record here is NOT an
    operational integration: `status`, `production_approved` and the merchant's own configuration
    decide what can actually be used.
    """

    class Category(models.TextChoices):
        MOBILE_MONEY = "MOBILE_MONEY"
        CARD_ACQUIRER = "CARD_ACQUIRER"  # e.g. Lipa Payments SoftPOS
        CARD_SCHEME = "CARD_SCHEME"  # Visa, Mastercard: networks, not integrations
        BANK = "BANK"

    class Status(models.TextChoices):
        PLANNED = "PLANNED"  # no work started
        INTEGRATION_PENDING = "INTEGRATION_PENDING"  # waiting for docs, access or contract
        SANDBOX = "SANDBOX"  # adapter built and tested against the provider's sandbox
        CERTIFICATION = "CERTIFICATION"  # in the provider's go-live review
        LIVE = "LIVE"  # approved for real money
        SUSPENDED = "SUSPENDED"

    class Integration(models.TextChoices):
        NONE = "NONE"
        DARAJA = "DARAJA"
        LIPA_SOFTPOS = "LIPA_SOFTPOS"

    class Health(models.TextChoices):
        UP = "UP"
        DEGRADED = "DEGRADED"
        DOWN = "DOWN"

    id = models.SlugField(primary_key=True, max_length=40)
    country = models.ForeignKey("markets.Country", on_delete=models.PROTECT, related_name="providers")
    name = models.CharField(max_length=80)
    display_name = models.CharField(max_length=80, blank=True, default="")
    category = models.CharField(max_length=16, choices=Category.choices)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PLANNED)
    currencies = models.JSONField(default=list)
    methods = models.JSONField(default=list, help_text="App payment methods this provider can serve")
    integration = models.CharField(max_length=16, choices=Integration.choices, default=Integration.NONE)
    api_config = models.JSONField(default=dict, blank=True, help_text="Non-secret settings (base URLs, versions)")
    capabilities = models.JSONField(default=dict, blank=True, help_text="e.g. {stk_push: true, status_query: true, refunds: false}")
    production_approved = models.BooleanField(default=False)
    approval_note = models.CharField(max_length=300, blank=True, default="")
    settlement_config = models.JSONField(default=dict, blank=True)
    simulatable = models.BooleanField(default=True, help_text="May be simulated by the sandbox adapter in development")
    health = models.CharField(max_length=10, choices=Health.choices, default=Health.UP)
    last_callback_at = models.DateTimeField(null=True, blank=True)
    priority = models.PositiveSmallIntegerField(default=100)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["country_id", "priority", "id"]

    def __str__(self):
        return self.id

    @property
    def label(self) -> str:
        return self.display_name or self.name


class MerchantProviderConfig(models.Model):
    """
    One merchant's own credentials and collection account at one provider (optionally per
    branch). Secrets are encrypted at rest and never returned by any API.
    """

    class Mode(models.TextChoices):
        SIMULATED = "SIMULATED"  # development only: the sandbox adapter, no provider called
        PROVIDER_SANDBOX = "PROVIDER_SANDBOX"  # the provider's own test environment
        PRODUCTION = "PRODUCTION"

    class Status(models.TextChoices):
        PENDING = "PENDING"
        ACTIVE = "ACTIVE"
        SUSPENDED = "SUSPENDED"

    class ShortcodeType(models.TextChoices):
        PAYBILL = "PAYBILL"
        TILL = "TILL"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.CASCADE, related_name="provider_configs")
    branch = models.ForeignKey("merchants.Branch", null=True, blank=True, on_delete=models.CASCADE, related_name="provider_configs")
    provider = models.ForeignKey(Provider, on_delete=models.PROTECT, related_name="merchant_configs")
    mode = models.CharField(max_length=20, choices=Mode.choices)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    # Daraja: business shortcode (PayBill or the store number of a Till) and the till/party B.
    shortcode = models.CharField(max_length=20, blank=True, default="")
    shortcode_type = models.CharField(max_length=8, choices=ShortcodeType.choices, blank=True, default="")
    till_number = models.CharField(max_length=20, blank=True, default="")
    account_reference = models.CharField(max_length=12, blank=True, default="")
    consumer_key = EncryptedTextField(blank=True, null=True)
    consumer_secret = EncryptedTextField(blank=True, null=True)
    passkey = EncryptedTextField(blank=True, null=True)
    initiator_name = models.CharField(max_length=60, blank=True, default="")
    security_credential = EncryptedTextField(blank=True, null=True)
    # Card acquiring (SoftPOS): merchant/terminal identifiers issued by the acquirer.
    acquirer_merchant_id = models.CharField(max_length=60, blank=True, default="")
    extra = models.JSONField(default=dict, blank=True)
    c2b_registered_at = models.DateTimeField(null=True, blank=True)
    activated_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["merchant", "provider", "branch"], name="provider_config_unique"),
            models.UniqueConstraint(
                fields=["merchant", "provider"], condition=models.Q(branch__isnull=True), name="provider_config_unique_merchant_wide"
            ),
        ]

    @property
    def sandbox(self) -> bool:
        return self.mode != self.Mode.PRODUCTION

    def masked(self) -> dict:
        def m(v):
            return None if not v else f"••••{str(v)[-4:]}"

        return {
            "id": str(self.id),
            "providerId": self.provider_id,
            "branchId": str(self.branch_id) if self.branch_id else None,
            "mode": self.mode,
            "status": self.status,
            "shortcode": self.shortcode,
            "shortcodeType": self.shortcode_type,
            "tillNumber": self.till_number,
            "consumerKey": m(self.consumer_key),
            "consumerSecretSet": bool(self.consumer_secret),
            "passkeySet": bool(self.passkey),
            "acquirerMerchantId": self.acquirer_merchant_id,
            "c2bRegistered": self.c2b_registered_at is not None,
        }
