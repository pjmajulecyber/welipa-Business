"""
Encryption at rest for provider credentials and settlement account numbers (Fernet: AES-128-CBC +
HMAC-SHA256). The key lives in the secret store / environment, never in the database or code.
"""

import base64
import hashlib
import hmac
import secrets

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db import models


def _fernet() -> Fernet:
    key = settings.FIELD_ENCRYPTION_KEY.encode()
    try:
        return Fernet(key)
    except ValueError:
        # Accept any 32-byte secret by deriving a proper Fernet key from it.
        return Fernet(base64.urlsafe_b64encode(hashlib.sha256(key).digest()))


def encrypt(plain: str) -> str:
    return _fernet().encrypt(plain.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as e:
        raise ValueError("Cannot decrypt value: wrong FIELD_ENCRYPTION_KEY?") from e


class EncryptedTextField(models.TextField):
    """Stores ciphertext; Python code only ever sees the plain value."""

    def from_db_value(self, value, expression, connection):
        return None if value in (None, "") else decrypt(value)

    def get_prep_value(self, value):
        return None if value in (None, "") else encrypt(str(value))


def hash_secret(value: str) -> str:
    """Keyed hash for tokens and OTP codes (never stored in clear)."""
    return hmac.new(settings.SECRET_KEY.encode(), value.encode(), hashlib.sha256).hexdigest()


def token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())
