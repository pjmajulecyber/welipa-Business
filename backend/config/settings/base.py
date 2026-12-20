"""
Settings shared by every environment. Everything secret or environment-specific comes from
environment variables (see .env.example); nothing secret is committed.
"""

import os
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlparse

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent.parent


def env(name: str, default: str | None = None, *, required: bool = False) -> str:
    value = os.environ.get(name, default)
    if required and not value:
        raise ImproperlyConfigured(f"Environment variable {name} is required")
    return value or ""


def env_bool(name: str, default: bool = False) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def database_from_url(url: str) -> dict:
    u = urlparse(url)
    if u.scheme not in {"postgres", "postgresql"}:
        raise ImproperlyConfigured("DATABASE_URL must be a PostgreSQL URL: money uses NUMERIC and ledger triggers need PostgreSQL")
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": u.path.lstrip("/"),
        "USER": u.username or "",
        "PASSWORD": u.password or "",
        "HOST": u.hostname or "",
        "PORT": str(u.port or 5432),
        "CONN_MAX_AGE": 60,
        "ATOMIC_REQUESTS": False,
        "OPTIONS": {"sslmode": os.environ.get("DATABASE_SSLMODE", "prefer")},
    }


# development | staging | production
WELIPA_ENV = env("WELIPA_ENV", "development")

SECRET_KEY = env("DJANGO_SECRET_KEY", required=True)
DEBUG = False
ALLOWED_HOSTS = [h.strip() for h in env("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",") if h.strip()]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "drf_spectacular",
    # Welipa Business
    "apps.markets",
    "apps.accounts",
    "apps.merchants",
    "apps.team",
    "apps.providers",
    "apps.fees",
    "apps.ledger",
    "apps.payments",
    "apps.sales",
    "apps.settlements",
    "apps.reconciliation",
    "apps.disputes",
    "apps.risk",
    "apps.notifications",
    "apps.reports",
    "apps.audit",
    "apps.administration",
]

MIDDLEWARE = [
    "common.middleware.RequestIdMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "common.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]

DATABASES = {"default": database_from_url(env("DATABASE_URL", required=True))}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_USER_MODEL = "accounts.User"
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
]
PASSWORD_HASHERS = ["django.contrib.auth.hashers.PBKDF2PasswordHasher"]

LANGUAGE_CODE = "en"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_ROOT = Path(env("MEDIA_ROOT", str(BASE_DIR / "media")))

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.accounts.authentication.AccessTokenAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "EXCEPTION_HANDLER": "common.exceptions.api_exception_handler",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_THROTTLE_CLASSES": ["common.throttling.UserOrIpRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {"user_or_ip": "240/min", "otp": "5/10min", "callback": "600/min"},
    "UNAUTHENTICATED_USER": None,
}

SPECTACULAR_SETTINGS = {
    "TITLE": "Welipa Business API",
    "DESCRIPTION": "Merchant payment acceptance and business management. Money is a decimal string; errors use {error:{code,message,details}}.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SCHEMA_PATH_PREFIX": "/api/v1",
    # Views are plain APIViews; field-level contracts live in the app's Zod schemas (see docs/api.md).
    "DISABLE_ERRORS_AND_WARNINGS": True,
}

# ---- Tokens -------------------------------------------------------------------------------
JWT_SIGNING_KEY = env("JWT_SIGNING_KEY", required=True)
ACCESS_TOKEN_TTL = timedelta(minutes=int(env("ACCESS_TOKEN_TTL_MINUTES", "15")))
REFRESH_TOKEN_TTL = timedelta(days=int(env("REFRESH_TOKEN_TTL_DAYS", "30")))
ADMIN_ACCESS_TOKEN_TTL = timedelta(minutes=int(env("ADMIN_ACCESS_TOKEN_TTL_MINUTES", "10")))

# ---- OTP ----------------------------------------------------------------------------------
OTP_LENGTH = 6
OTP_TTL = timedelta(minutes=5)
OTP_RESEND_AFTER_SECONDS = 30
OTP_MAX_ATTEMPTS = 5
# "console" (development only: logs the code), "fixed" (tests/dev: code 123456), or "sms" (production).
OTP_DELIVERY = env("OTP_DELIVERY", "console")

# ---- Encryption of credentials and account numbers at rest -------------------------------
FIELD_ENCRYPTION_KEY = env("FIELD_ENCRYPTION_KEY", required=True)

# ---- Payments -----------------------------------------------------------------------------
# Public HTTPS base URL that providers call back on (e.g. https://api.welipa.co.ke).
PUBLIC_BASE_URL = env("PUBLIC_BASE_URL", "http://localhost:8000")
# Sandbox (simulated) providers. Never available in production; see prod.py.
SANDBOX_PROVIDERS_ENABLED = env_bool("SANDBOX_PROVIDERS_ENABLED", True)
# Safaricom Daraja: "sandbox" or "production". Credentials are per merchant configuration.
DARAJA_BASE_URLS = {
    "sandbox": "https://sandbox.safaricom.co.ke",
    "production": "https://api.safaricom.co.ke",
}
# ---- Payment mode --------------------------------------------------------------------------
# "mock": simulated providers (development). "daraja_sandbox": M-Pesa goes to Safaricom's Daraja
# sandbox with the sandbox credentials below; nothing is simulated for M-Pesa. Production payments
# are never enabled through this switch (see validate below and prod.py).
PAYMENT_MODE = env("PAYMENT_MODE", "mock").strip().lower()
if PAYMENT_MODE not in {"mock", "daraja_sandbox"}:
    raise ImproperlyConfigured("PAYMENT_MODE must be 'mock' or 'daraja_sandbox'")
DARAJA_ENVIRONMENT = env("DARAJA_ENVIRONMENT", "sandbox").strip().lower()
if DARAJA_ENVIRONMENT != "sandbox":
    raise ImproperlyConfigured("Only DARAJA_ENVIRONMENT=sandbox is supported: production M-Pesa is not enabled")
if env("DARAJA_BASE_URL"):
    if urlparse(env("DARAJA_BASE_URL")).hostname != "sandbox.safaricom.co.ke":
        raise ImproperlyConfigured("DARAJA_BASE_URL must be Safaricom's sandbox (https://sandbox.safaricom.co.ke)")
    DARAJA_BASE_URLS["sandbox"] = env("DARAJA_BASE_URL").rstrip("/")
# Safaricom's sandbox app credentials (secrets: .env locally, secret manager elsewhere; never logged).
# DARAJA_* is the project's naming; MPESA_* (Safaricom's common naming) is accepted as a fallback.
DARAJA_SANDBOX = {
    "consumer_key": env("DARAJA_CONSUMER_KEY") or env("MPESA_CONSUMER_KEY"),
    "consumer_secret": env("DARAJA_CONSUMER_SECRET") or env("MPESA_CONSUMER_SECRET"),
    "shortcode": env("DARAJA_SHORTCODE") or env("MPESA_SHORTCODE"),
    "passkey": env("DARAJA_PASSKEY") or env("MPESA_PASSKEY"),
}
# Public HTTPS base Safaricom calls back to; the payment id and a per-payment secret are appended.
DARAJA_CALLBACK_URL = env("DARAJA_CALLBACK_URL")
# Optional allow-list of source IPs for provider callbacks (comma separated). Empty = not enforced.
DARAJA_CALLBACK_ALLOWED_IPS = [ip.strip() for ip in env("DARAJA_CALLBACK_ALLOWED_IPS", "").split(",") if ip.strip()]
PROVIDER_HTTP_TIMEOUT = float(env("PROVIDER_HTTP_TIMEOUT_SECONDS", "15"))
# How long an STK push waits for the customer before WELIPA queries the provider.
STK_QUERY_AFTER = timedelta(seconds=int(env("STK_QUERY_AFTER_SECONDS", "45")))
PAYMENT_UNRESOLVED_AFTER = timedelta(minutes=int(env("PAYMENT_UNRESOLVED_AFTER_MINUTES", "10")))

# ---- Celery -------------------------------------------------------------------------------
REDIS_URL = env("REDIS_URL", "redis://localhost:6379/0")
CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = None
CELERY_TASK_ACKS_LATE = True
CELERY_TASK_REJECT_ON_WORKER_LOST = True
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
CELERY_TIMEZONE = "UTC"
CELERY_BEAT_SCHEDULE = {
    "requery-unresolved-payments": {"task": "apps.payments.tasks.requery_unresolved", "schedule": 60.0},
    "expire-payment-links": {"task": "apps.payments.tasks.expire_links", "schedule": 300.0},
    "build-settlement-batches": {"task": "apps.settlements.tasks.build_batches", "schedule": 3600.0},
    "run-reconciliation": {"task": "apps.reconciliation.tasks.run_reconciliation", "schedule": 3600.0},
}

CACHES = {"default": {"BACKEND": "django.core.cache.backends.redis.RedisCache", "LOCATION": REDIS_URL}}

# ---- CORS (web preview of the app; native apps don't need it) -----------------------------
CORS_ALLOWED_ORIGINS = [o.strip() for o in env("CORS_ALLOWED_ORIGINS", "").split(",") if o.strip()]

# ---- Logging: structured JSON lines -------------------------------------------------------
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {"request_id": {"()": "common.logging.RequestIdFilter"}},
    "formatters": {"json": {"()": "common.logging.JsonFormatter"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "json", "filters": ["request_id"]}},
    "root": {"handlers": ["console"], "level": env("LOG_LEVEL", "INFO")},
    "loggers": {"django.db.backends": {"level": "WARNING"}},
}

SENTRY_DSN = env("SENTRY_DSN", "")
if SENTRY_DSN:
    import sentry_sdk

    # send_default_pii=False: phone numbers and names never leave for error monitoring.
    sentry_sdk.init(dsn=SENTRY_DSN, environment=WELIPA_ENV, send_default_pii=False, traces_sample_rate=0.0)

# The app calls paths without trailing slashes (/api/v1/payments).
APPEND_SLASH = False

# Development convenience only: approve a submitted KYB after N seconds so the app can be tried
# end to end. prod.py forces this off; real approval is a WELIPA compliance decision (admin API).
DEV_AUTO_APPROVE_KYB_SECONDS = int(env("DEV_AUTO_APPROVE_KYB_SECONDS", "0"))
# Base URL of the hosted payment-link page.
PAYMENT_LINK_BASE_URL = env("PAYMENT_LINK_BASE_URL", "https://pay.welipa.example")

# Compliance gates for merchant approval. Production turns both on (prod.py).
REQUIRE_SANCTIONS_SCREENING = env_bool("REQUIRE_SANCTIONS_SCREENING", False)
REQUIRE_BENEFICIAL_OWNERS = env_bool("REQUIRE_BENEFICIAL_OWNERS", False)
RISK_MAX_REQUESTS_PER_PHONE_10MIN = int(env("RISK_MAX_REQUESTS_PER_PHONE_10MIN", "5"))
SMS_GATEWAY = env("SMS_GATEWAY", "")
