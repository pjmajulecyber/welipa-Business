"""
SMS delivery. No SMS gateway contract exists yet, so production fails closed: OTP sign-in in
production needs SMS_GATEWAY configured (see docs/deployment.md).
"""

import logging

from django.conf import settings

log = logging.getLogger("welipa.sms")


class SmsNotConfigured(Exception):
    pass


def send_sms(phone: str, text: str) -> None:
    gateway = getattr(settings, "SMS_GATEWAY", "")
    if not gateway:
        from common.exceptions import ApiError

        log.error("SMS gateway not configured; cannot send to …%s", phone[-3:])
        raise ApiError("PROVIDER_UNAVAILABLE", "We can't send SMS codes right now.", status=503)
    raise SmsNotConfigured(f"SMS gateway {gateway!r} has no adapter yet")
