import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class AuditLog(models.Model):
    """
    Append-only record of every security- or money-relevant action, by merchant staff, WELIPA
    administrators, providers and the system. A database trigger refuses UPDATE and DELETE.

    `activity` marks the entries merchants see in their team activity feed (GET /activity).
    """

    class Actor(models.TextChoices):
        MERCHANT_USER = "MERCHANT_USER"
        ADMIN = "ADMIN"
        SYSTEM = "SYSTEM"
        PROVIDER = "PROVIDER"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    at = models.DateTimeField(default=timezone.now, db_index=True)
    actor_type = models.CharField(max_length=16, choices=Actor.choices)
    actor_user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    employee = models.ForeignKey("team.Employee", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.SET_NULL, related_name="+", db_index=True)
    action = models.CharField(max_length=60, db_index=True)
    object_type = models.CharField(max_length=40, blank=True, default="")
    object_id = models.CharField(max_length=64, blank=True, default="")
    activity = models.CharField(max_length=30, blank=True, default="", db_index=True)
    detail = models.CharField(max_length=300, null=True, blank=True)
    branch = models.ForeignKey("merchants.Branch", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    device_name = models.CharField(max_length=80, null=True, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    request_id = models.CharField(max_length=64, blank=True, default="")
    data = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-at"]
        indexes = [models.Index(fields=["merchant", "-at"])]
