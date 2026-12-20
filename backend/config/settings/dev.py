import os
from pathlib import Path


def _load_dotenv(path: Path) -> None:
    """Development only: KEY=VALUE lines from backend/.env, never overriding the real environment.
    Values are never logged. Staging/production take secrets from the platform's secret manager."""
    if not path.is_file():
        return
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv(Path(__file__).resolve().parents[2] / ".env")

os.environ.setdefault("DJANGO_SECRET_KEY", "dev-only-insecure-secret-key-change-me")
os.environ.setdefault("JWT_SIGNING_KEY", "dev-only-insecure-jwt-key-change-me-please")
# Fernet key for development only (32 url-safe base64 bytes).
os.environ.setdefault("FIELD_ENCRYPTION_KEY", "ZGV2LW9ubHktZmllbGQta2V5LWRvLW5vdC11c2UhISE=")
os.environ.setdefault("DATABASE_URL", "postgres://welipa@127.0.0.1:5433/welipa_business")
os.environ.setdefault("REDIS_URL", "redis://127.0.0.1:6380/0")

from .base import *  # noqa: E402,F403

DEBUG = True
WELIPA_ENV = "development"
SANDBOX_PROVIDERS_ENABLED = True
OTP_DELIVERY = os.environ.get("OTP_DELIVERY", "fixed")  # code 123456 in development
DEV_AUTO_APPROVE_KYB_SECONDS = int(os.environ.get("DEV_AUTO_APPROVE_KYB_SECONDS", "20"))
CORS_ALLOWED_ORIGINS = CORS_ALLOWED_ORIGINS or ["http://localhost:8081", "http://localhost:19006"]  # noqa: F405
