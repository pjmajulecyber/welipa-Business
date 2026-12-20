import uuid

from django.db import models
from django.db.models import Q
from django.utils import timezone

from common.money import MoneyField


class Sale(models.Model):
    """
    What the customer is buying (POS sale). Distinct from the payment that settles it: a sale can
    have failed payment attempts and one verified payment. No inventory or ERP here.
    """

    class Status(models.TextChoices):
        OPEN = "OPEN"
        COMPLETED = "COMPLETED"
        CANCELLED = "CANCELLED"
        PARTIALLY_REFUNDED = "PARTIALLY_REFUNDED"
        REFUNDED = "REFUNDED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reference = models.CharField(max_length=32, unique=True)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.PROTECT, related_name="sales")
    branch = models.ForeignKey("merchants.Branch", on_delete=models.PROTECT, related_name="sales")
    cashier = models.ForeignKey("team.Employee", on_delete=models.PROTECT, related_name="sales")
    currency = models.CharField(max_length=3)
    subtotal = MoneyField()
    discount = MoneyField(default=0)
    tax = MoneyField(default=0)
    total = MoneyField()
    note = models.CharField(max_length=200, null=True, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)
    created_at = models.DateTimeField(default=timezone.now)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.CheckConstraint(condition=Q(total__gt=0) & Q(discount__gte=0) & Q(tax__gte=0), name="sale_amounts_valid")]


class SaleItem(models.Model):
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name="items")
    name = models.CharField(max_length=120)
    quantity = models.DecimalField(max_digits=12, decimal_places=3)
    unit_price = MoneyField()
    line_total = MoneyField()


class Receipt(models.Model):
    """
    POS payment receipt (never an invoice). Issued only for a verified SUCCESSFUL payment, once.
    Auth codes and masked cards come only from the provider/acquirer.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    number = models.CharField(max_length=32, unique=True)
    merchant = models.ForeignKey("merchants.Merchant", on_delete=models.PROTECT, related_name="receipts")
    branch = models.ForeignKey("merchants.Branch", on_delete=models.PROTECT, related_name="+")
    cashier = models.ForeignKey("team.Employee", on_delete=models.PROTECT, related_name="+")
    payment = models.OneToOneField("payments.Payment", on_delete=models.PROTECT, related_name="receipt")
    sale = models.ForeignKey(Sale, null=True, blank=True, on_delete=models.PROTECT, related_name="receipts")
    method = models.CharField(max_length=16)
    provider_name = models.CharField(max_length=80, null=True, blank=True)
    provider_reference = models.CharField(max_length=60, null=True, blank=True)
    amount = MoneyField()
    customer_fees = MoneyField(default=0)
    total = MoneyField()
    currency = models.CharField(max_length=3)
    sandbox = models.BooleanField(default=False)
    issued_at = models.DateTimeField(default=timezone.now)


class ReceiptShare(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    receipt = models.ForeignKey(Receipt, on_delete=models.CASCADE, related_name="shares")
    channel = models.CharField(max_length=8)
    to_masked = models.CharField(max_length=60)
    message = models.ForeignKey("notifications.OutboundMessage", null=True, on_delete=models.SET_NULL, related_name="+")
    shared_by = models.ForeignKey("team.Employee", on_delete=models.PROTECT, related_name="+")
    at = models.DateTimeField(default=timezone.now)
