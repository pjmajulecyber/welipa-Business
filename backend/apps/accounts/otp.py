"""
One-time codes for phone verification. Only a keyed hash is stored; attempts are limited; codes
expire. Delivery: "sms" in production (provider adapter), "console"/"fixed" only in development
and tests. A code is never written to logs in production.
"""

import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from common.crypto import constant_time_equals, hash_secret
from common.exceptions import ApiError
from common.timeutil import iso

from .models import OtpChallenge

log = logging.getLogger("welipa.otp")
FIXED_CODE = "123456"


def _generate() -> str:
    if settings.OTP_DELIVERY == "fixed":
        return FIXED_CODE
    return "".join(secrets.choice("0123456789") for _ in range(settings.OTP_LENGTH))


def _deliver(phone: str, code: str):
    mode = settings.OTP_DELIVERY
    if mode == "sms":
        from apps.notifications.sms import send_sms

        send_sms(phone, f"Your Welipa Business code is {code}. It expires in 5 minutes. Never share it.")
    elif mode == "console" and settings.DEBUG:
        log.warning("DEVELOPMENT OTP for %s: %s", phone[-4:], code)


def start(phone: str, purpose: str, device_id: str = "") -> dict:
    code = _generate()
    ch = OtpChallenge.objects.create(
        phone=phone,
        purpose=purpose,
        device_id=device_id,
        code_hash=hash_secret(f"{phone}:{code}"),
        expires_at=timezone.now() + settings.OTP_TTL,
    )
    _deliver(phone, code)
    return {
        "challengeId": str(ch.id),
        "resendAfterSeconds": settings.OTP_RESEND_AFTER_SECONDS,
        "expiresAt": iso(ch.expires_at),
        "codeLength": settings.OTP_LENGTH,
    }


def verify(challenge_id: str, code: str) -> OtpChallenge:
    # The failed-attempt counter must be committed before the error is raised: raising inside the
    # atomic block would roll it back and allow unlimited guessing.
    error = None
    with transaction.atomic():
        ch = OtpChallenge.objects.select_for_update().filter(id=challenge_id).first() if _is_uuid(challenge_id) else None
        if ch is None or ch.used_at is not None or ch.expires_at < timezone.now():
            error = "This code has expired. Request a new one."
        elif ch.attempts >= settings.OTP_MAX_ATTEMPTS:
            error = "Too many attempts. Request a new code."
        else:
            ch.attempts += 1
            if constant_time_equals(ch.code_hash, hash_secret(f"{ch.phone}:{code}")):
                ch.used_at = timezone.now()
                ch.save(update_fields=["attempts", "used_at"])
            else:
                ch.save(update_fields=["attempts"])
                error = "That code is not right."
    if error:
        raise ApiError("INVALID_OTP", error, status=400)
    return ch


def _is_uuid(v: str) -> bool:
    import uuid

    try:
        uuid.UUID(str(v))
        return True
    except ValueError:
        return False


def purge_expired():
    OtpChallenge.objects.filter(expires_at__lt=timezone.now() - timedelta(days=1)).delete()
