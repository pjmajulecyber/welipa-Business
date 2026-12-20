"""
Staging and production. Fails closed: missing secrets stop the process at start-up, sandbox
providers are switched off, and OTP must go out by SMS.
"""

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import env, env_bool

if WELIPA_ENV not in {"staging", "production"}:  # noqa: F405
    raise ImproperlyConfigured("prod settings need WELIPA_ENV=staging or production")

DEBUG = False
# Simulated providers can never run in production. Staging may opt in explicitly.
DEV_AUTO_APPROVE_KYB_SECONDS = 0
SANDBOX_PROVIDERS_ENABLED = WELIPA_ENV == "staging" and env_bool("SANDBOX_PROVIDERS_ENABLED", False)  # noqa: F405
if WELIPA_ENV == "production" and OTP_DELIVERY != "sms":  # noqa: F405
    raise ImproperlyConfigured("Production must deliver OTPs by SMS (OTP_DELIVERY=sms)")
if not PUBLIC_BASE_URL.startswith("https://"):  # noqa: F405
    raise ImproperlyConfigured("PUBLIC_BASE_URL must be HTTPS so providers can call back securely")

if WELIPA_ENV == "production" and PAYMENT_MODE != "mock":  # noqa: F405
    raise ImproperlyConfigured("PAYMENT_MODE=daraja_sandbox is not allowed in production")

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = env_bool("SECURE_SSL_REDIRECT", True)
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_CONTENT_TYPE_NOSNIFF = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
X_FRAME_OPTIONS = "DENY"
DATABASES["default"]["OPTIONS"]["sslmode"] = env("DATABASE_SSLMODE", "require")  # noqa: F405
REQUIRE_SANCTIONS_SCREENING = WELIPA_ENV == "production" or env_bool("REQUIRE_SANCTIONS_SCREENING", False)  # noqa: F405
REQUIRE_BENEFICIAL_OWNERS = WELIPA_ENV == "production" or env_bool("REQUIRE_BENEFICIAL_OWNERS", False)  # noqa: F405
