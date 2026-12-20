"""
Access tokens: short-lived JWTs (HS256) naming the user and the session. Refresh tokens: opaque
random strings, stored only as keyed hashes, rotated on every use.
"""

from datetime import timedelta

import jwt
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from common.crypto import hash_secret, token
from common.exceptions import ApiError
from common.timeutil import iso

from .models import RefreshToken, Session

ALGORITHM = "HS256"


def _access(session: Session) -> tuple[str, str]:
    now = timezone.now()
    ttl = settings.ADMIN_ACCESS_TOKEN_TTL if session.is_admin else settings.ACCESS_TOKEN_TTL
    exp = now + ttl
    payload = {
        "sub": str(session.user_id),
        "sid": str(session.id),
        "adm": session.is_admin,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "typ": "access",
    }
    return jwt.encode(payload, settings.JWT_SIGNING_KEY, algorithm=ALGORITHM), iso(exp)


def _new_refresh(session: Session) -> str:
    raw = "rt_" + token(32)
    ttl = settings.ADMIN_ACCESS_TOKEN_TTL * 6 if session.is_admin else settings.REFRESH_TOKEN_TTL
    RefreshToken.objects.create(session=session, token_hash=hash_secret(raw), expires_at=timezone.now() + ttl)
    return raw


def issue(session: Session) -> dict:
    access, exp = _access(session)
    return {"accessToken": access, "refreshToken": _new_refresh(session), "accessTokenExpiresAt": exp}


def start_session(user, *, device=None, is_admin=False, ip=None, mfa_verified=False) -> Session:
    ttl = timedelta(hours=12) if is_admin else settings.REFRESH_TOKEN_TTL
    return Session.objects.create(
        user=user, device=device, is_admin=is_admin, mfa_verified=mfa_verified, ip=ip, expires_at=timezone.now() + ttl
    )


def decode_access(raw: str) -> dict:
    try:
        claims = jwt.decode(raw, settings.JWT_SIGNING_KEY, algorithms=[ALGORITHM], options={"require": ["exp", "sid", "sub"]})
    except jwt.ExpiredSignatureError:
        raise ApiError("SESSION_EXPIRED", "Your session has expired.", status=401)
    except jwt.InvalidTokenError:
        raise ApiError("UNAUTHORIZED", status=401)
    if claims.get("typ") != "access":
        raise ApiError("UNAUTHORIZED", status=401)
    return claims


def rotate(raw: str) -> dict:
    """Exchange a refresh token for new tokens. Reuse of a spent token revokes the session.

    Errors are raised after the transaction commits, so the revocation on reuse is never rolled back.
    """
    error = None
    with transaction.atomic():
        rt = (
            RefreshToken.objects.select_for_update(of=("self",)).select_related("session").filter(token_hash=hash_secret(raw or "")).first()
        )
        if rt is None:
            error = ApiError("UNAUTHORIZED", status=401)
        elif rt.used_at is not None:
            rt.session.revoke("refresh_token_reuse")
            error = ApiError("UNAUTHORIZED", "This session was ended for your security. Sign in again.", status=401)
        elif rt.expires_at <= timezone.now() or not rt.session.is_live:
            error = ApiError("SESSION_EXPIRED", status=401)
        else:
            rt.used_at = timezone.now()
            rt.save(update_fields=["used_at"])
            tokens = issue(rt.session)
    if error:
        raise error
    return tokens


def revoke_user_sessions(user, reason: str) -> int:
    n = 0
    for s in Session.objects.filter(user=user, revoked_at__isnull=True):
        s.revoke(reason)
        n += 1
    return n
