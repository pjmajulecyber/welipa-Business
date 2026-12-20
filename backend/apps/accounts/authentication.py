from django.utils import timezone
from rest_framework import authentication, exceptions

from .models import Session
from .tokens import decode_access


class _AuthFailed(exceptions.AuthenticationFailed):
    def __init__(self, code: str, message: str = "Sign in again."):
        super().__init__(message)
        self.welipa_code = code


class AccessTokenAuthentication(authentication.BaseAuthentication):
    """Bearer access token → (user, session). The session is checked on every request."""

    def authenticate(self, request):
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            return None
        from common.exceptions import ApiError

        try:
            claims = decode_access(header[7:].strip())
        except ApiError as e:
            raise _AuthFailed(e.code, e.message or "Sign in again.")
        session = Session.objects.select_related("user", "device").filter(id=claims["sid"], user_id=claims["sub"]).first()
        if session is None or not session.is_live or not session.user.is_active:
            raise _AuthFailed("UNAUTHORIZED")
        if session.is_admin and not session.mfa_verified:
            raise _AuthFailed("UNAUTHORIZED", "Multi-factor authentication required.")
        if session.device_id:
            type(session.device).objects.filter(pk=session.device_id).update(last_seen_at=timezone.now())
        return session.user, session

    def authenticate_header(self, request):
        return "Bearer"
