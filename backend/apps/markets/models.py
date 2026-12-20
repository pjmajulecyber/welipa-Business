from django.db import models


class Currency(models.Model):
    code = models.CharField(primary_key=True, max_length=3)
    name = models.CharField(max_length=60)
    exponent = models.PositiveSmallIntegerField(default=2)

    def __str__(self):
        return self.code


class Country(models.Model):
    """
    An operating market. Each country carries its own currency, time zone, phone rules, limits and
    KYB requirements. `enabled` = merchants may onboard; `live_payments` = regulator/partner
    approval exists for real money in this market.
    """

    class Launch(models.TextChoices):
        LIVE = "LIVE"
        PILOT = "PILOT"
        PLANNED = "PLANNED"

    code = models.CharField(primary_key=True, max_length=2)
    name = models.CharField(max_length=60)
    currency = models.ForeignKey(Currency, on_delete=models.PROTECT)
    time_zone = models.CharField(max_length=60)
    dial_code = models.CharField(max_length=6)
    qr_scheme = models.CharField(max_length=10, default="WELIPA")
    launch = models.CharField(max_length=10, choices=Launch.choices, default=Launch.PLANNED)
    enabled = models.BooleanField(default=False)
    live_payments = models.BooleanField(default=False, help_text="Legal, commercial and regulatory approval to move real money here.")
    min_amount = models.DecimalField(max_digits=18, decimal_places=2)
    max_amount = models.DecimalField(max_digits=18, decimal_places=2)
    daily_limit = models.DecimalField(max_digits=18, decimal_places=2, help_text="Default per-merchant daily collection limit")

    class Meta:
        verbose_name_plural = "countries"

    def __str__(self):
        return self.code


class KybRequirement(models.Model):
    """Documents a merchant must provide, per country and (optionally) business category."""

    country = models.ForeignKey(Country, on_delete=models.CASCADE, related_name="kyb_requirements")
    category = models.CharField(max_length=20, blank=True, default="", help_text="Empty = every category")
    document_type = models.CharField(max_length=40)
    required = models.BooleanField(default=True)

    class Meta:
        unique_together = [("country", "category", "document_type")]
