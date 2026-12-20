import re

from rest_framework.throttling import SimpleRateThrottle as _DrfSimpleRateThrottle

_UNITS = {"s": 1, "sec": 1, "m": 60, "min": 60, "h": 3600, "hour": 3600, "d": 86400, "day": 86400}


class SimpleRateThrottle(_DrfSimpleRateThrottle):
    """Accepts multi-unit periods such as "5/10min" as well as DRF's "240/min"."""

    def parse_rate(self, rate):
        if rate is None:
            return (None, None)
        num, period = rate.split("/")
        m = re.fullmatch(r"(\d*)\s*([a-z]+)", period.strip().lower())
        if not m or m.group(2) not in _UNITS:
            raise ValueError(f"Bad throttle rate: {rate}")
        return int(num), int(m.group(1) or 1) * _UNITS[m.group(2)]


class UserOrIpRateThrottle(SimpleRateThrottle):
    scope = "user_or_ip"

    def get_cache_key(self, request, view):
        user = getattr(request, "user", None)
        ident = f"u{user.pk}" if user is not None and getattr(user, "is_authenticated", False) else self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class OtpThrottle(SimpleRateThrottle):
    """Per phone number (or per challenge when verifying) and per IP: stops OTP flooding and code guessing.

    Code checks are also capped per challenge in the database; this limits request volume.
    """

    scope = "otp"

    def get_cache_key(self, request, view):
        data = request.data if isinstance(request.data, dict) else {}
        subject = data.get("phone") or data.get("challengeId") or ""
        return self.cache_format % {"scope": self.scope, "ident": f"{str(subject)[:64]}|{self.get_ident(request)}"}


class CallbackThrottle(SimpleRateThrottle):
    scope = "callback"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}
