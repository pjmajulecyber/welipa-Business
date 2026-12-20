from rest_framework.throttling import SimpleRateThrottle


class UserOrIpRateThrottle(SimpleRateThrottle):
    scope = "user_or_ip"

    def get_cache_key(self, request, view):
        user = getattr(request, "user", None)
        ident = f"u{user.pk}" if user is not None and getattr(user, "is_authenticated", False) else self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class OtpThrottle(SimpleRateThrottle):
    """Per phone number and per IP: stops OTP flooding and code guessing."""

    scope = "otp"

    def get_cache_key(self, request, view):
        phone = (request.data or {}).get("phone") if isinstance(request.data, dict) else None
        return self.cache_format % {"scope": self.scope, "ident": f"{phone or ''}|{self.get_ident(request)}"}


class CallbackThrottle(SimpleRateThrottle):
    scope = "callback"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}
