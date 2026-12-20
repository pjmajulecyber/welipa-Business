import os

os.environ.setdefault("DJANGO_SECRET_KEY", "test-secret-key")
os.environ.setdefault("JWT_SIGNING_KEY", "test-jwt-signing-key-of-sufficient-length")
os.environ.setdefault("FIELD_ENCRYPTION_KEY", "dGVzdC1maWVsZC1rZXktMzItYnl0ZXMtbG9uZy0xMjM=")
os.environ.setdefault("DATABASE_URL", "postgres://welipa@127.0.0.1:5433/welipa_business")

from .base import *  # noqa: E402,F403

WELIPA_ENV = "test"
OTP_DELIVERY = "fixed"
SANDBOX_PROVIDERS_ENABLED = True
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
CELERY_TASK_ALWAYS_EAGER = True
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
REST_FRAMEWORK = {**REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": {"user_or_ip": "100000/min", "otp": "1000/min", "callback": "100000/min"}}  # noqa: F405
LOGGING = {"version": 1, "disable_existing_loggers": False, "root": {"level": "WARNING"}}
