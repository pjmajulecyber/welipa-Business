import uuid

from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models
from django.utils import timezone

from common.crypto import EncryptedTextField


class UserManager(BaseUserManager):
    def create_user(self, phone: str, **extra):
        user = self.model(phone=phone, **extra)
        user.set_unusable_password()  # merchant users sign in with phone + OTP only
        user.save(using=self._db)
        return user

    def create_superuser(self, phone: str, password: str, **extra):
        user = self.model(phone=phone, is_staff=True, is_superuser=True, **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user


class User(AbstractBaseUser, PermissionsMixin):
    """
    A person. Merchant staff sign in with phone + OTP (device-bound; the app passcode never leaves
    the device). WELIPA administrators (is_staff) additionally use a password and TOTP MFA.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    phone = models.CharField(max_length=16, unique=True)
    first_name = models.CharField(max_length=80, blank=True)
    last_name = models.CharField(max_length=80, blank=True)
    email = models.EmailField(blank=True, null=True)
    language = models.CharField(max_length=2, default="en")
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    mfa_secret = EncryptedTextField(blank=True, null=True)  # TOTP secret for WELIPA administrators
    created_at = models.DateTimeField(default=timezone.now)

    USERNAME_FIELD = "phone"
    REQUIRED_FIELDS: list[str] = []
    objects = UserManager()

    def __str__(self):
        return self.phone


class OtpChallenge(models.Model):
    class Purpose(models.TextChoices):
        REGISTER = "register"
        LOGIN = "login"
        RECOVERY = "recovery"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    phone = models.CharField(max_length=16, db_index=True)
    purpose = models.CharField(max_length=10, choices=Purpose.choices)
    code_hash = models.CharField(max_length=64)  # keyed hash; the code itself is never stored
    device_id = models.CharField(max_length=80, blank=True, default="")
    attempts = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)


class Device(models.Model):
    """
    A phone/tablet running Welipa Business. SoftPOS (Tap to Pay) status is set only from the
    certified partner's attestation result on the backend, never by the app alone.
    """

    class SoftPos(models.TextChoices):
        NOT_ELIGIBLE = "NOT_ELIGIBLE"
        ELIGIBLE = "ELIGIBLE"
        PENDING_ACTIVATION = "PENDING_ACTIVATION"
        ACTIVE = "ACTIVE"
        SUSPENDED = "SUSPENDED"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    client_id = models.CharField(max_length=80, help_text="Identifier the app sends at sign-in")
    merchant = models.ForeignKey("merchants.Merchant", null=True, blank=True, on_delete=models.CASCADE, related_name="devices")
    name = models.CharField(max_length=80, default="Phone")
    model = models.CharField(max_length=80, default="Android phone")
    platform = models.CharField(max_length=10, default="android")
    branch = models.ForeignKey("merchants.Branch", null=True, blank=True, on_delete=models.SET_NULL, related_name="devices")
    assigned_user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="devices")
    softpos = models.CharField(max_length=20, choices=SoftPos.choices, default=SoftPos.NOT_ELIGIBLE)
    softpos_reason = models.CharField(max_length=200, null=True, blank=True)
    softpos_terminal_id = models.CharField(max_length=80, blank=True, default="", help_text="Terminal id issued by the SoftPOS partner")
    registered_at = models.DateTimeField(default=timezone.now)
    last_seen_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["merchant", "client_id"], name="device_unique_per_merchant")]


class Session(models.Model):
    """
    One signed-in device. Revoking it ends access at once: every access token names its session
    and authentication checks the session on every request.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="sessions")
    device = models.ForeignKey(Device, null=True, blank=True, on_delete=models.SET_NULL, related_name="sessions")
    active_branch = models.ForeignKey("merchants.Branch", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    is_admin = models.BooleanField(default=False)
    mfa_verified = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_reason = models.CharField(max_length=60, blank=True, default="")
    ip = models.GenericIPAddressField(null=True, blank=True)

    @property
    def is_live(self) -> bool:
        return self.revoked_at is None and self.expires_at > timezone.now()

    def revoke(self, reason: str):
        if self.revoked_at is None:
            self.revoked_at = timezone.now()
            self.revoked_reason = reason
            self.save(update_fields=["revoked_at", "revoked_reason"])


class RefreshToken(models.Model):
    """
    Refresh tokens rotate on every use. Presenting one that was already used means it was copied:
    the whole session is revoked (theft detection). Only a keyed hash is stored.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(Session, on_delete=models.CASCADE, related_name="refresh_tokens")
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
