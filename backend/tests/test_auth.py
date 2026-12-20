from datetime import timedelta

import jwt
import pytest
from django.conf import settings
from django.utils import timezone

from apps.accounts.models import OtpChallenge

from .conftest import Api, new_phone, sign_in

pytestmark = pytest.mark.django_db


def test_register_verify_and_me():
    api, tokens = sign_in(new_phone(), purpose="register")
    assert set(tokens) == {"accessToken", "refreshToken", "accessTokenExpiresAt"}
    me = api.get("/me").json()
    assert me["merchantId"] is None and me["employee"]["role"] == "OWNER"
    assert "MANAGE_BUSINESS" in me["employee"]["permissions"]


def test_otp_is_hashed_and_wrong_code_rejected():
    api = Api()
    phone = new_phone()
    ch = api.post("/auth/register", {"phone": phone, "language": "en"}).json()
    row = OtpChallenge.objects.get(id=ch["challengeId"])
    assert "123456" not in row.code_hash
    r = api.post("/auth/verify-phone", {"challengeId": ch["challengeId"], "code": "000000"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_OTP"


def test_otp_attempts_are_limited():
    api = Api()
    ch = api.post("/auth/register", {"phone": new_phone(), "language": "en"}).json()
    for _ in range(settings.OTP_MAX_ATTEMPTS):
        api.post("/auth/verify-phone", {"challengeId": ch["challengeId"], "code": "000000"})
    r = api.post("/auth/verify-phone", {"challengeId": ch["challengeId"], "code": "123456"})
    assert r.json()["error"]["code"] == "INVALID_OTP"


def test_expired_otp_rejected():
    api = Api()
    ch = api.post("/auth/register", {"phone": new_phone(), "language": "en"}).json()
    OtpChallenge.objects.filter(id=ch["challengeId"]).update(expires_at=timezone.now() - timedelta(seconds=1))
    assert api.post("/auth/verify-phone", {"challengeId": ch["challengeId"], "code": "123456"}).status_code == 400


def test_login_unknown_phone_is_not_found():
    r = Api().post("/auth/login", {"phone": new_phone(), "deviceId": "x"})
    assert r.status_code == 404 and r.json()["error"]["code"] == "NOT_FOUND"


def test_register_existing_business_conflicts(biz):
    r = Api().post("/auth/register", {"phone": biz.owner_phone, "language": "en"})
    assert r.status_code == 409


def test_refresh_rotates_and_reuse_revokes_session():
    phone = new_phone()
    api, tokens = sign_in(phone, purpose="register")
    anon = Api()
    r1 = anon.post("/auth/refresh", {"refreshToken": tokens["refreshToken"]})
    assert r1.status_code == 200
    new = r1.json()
    assert new["refreshToken"] != tokens["refreshToken"]
    # Replaying the spent token is treated as theft: the whole session ends.
    r2 = anon.post("/auth/refresh", {"refreshToken": tokens["refreshToken"]})
    assert r2.status_code == 401
    assert anon.post("/auth/refresh", {"refreshToken": new["refreshToken"]}).status_code == 401
    assert Api(new["accessToken"]).get("/me").status_code == 401


def test_logout_revokes_access():
    api, _ = sign_in(new_phone(), purpose="register")
    assert api.post("/auth/logout").status_code == 200
    r = api.get("/me")
    assert r.status_code == 401 and r.json()["error"]["code"] == "UNAUTHORIZED"


def test_expired_access_token_says_session_expired():
    api, tokens = sign_in(new_phone(), purpose="register")
    claims = jwt.decode(tokens["accessToken"], settings.JWT_SIGNING_KEY, algorithms=["HS256"])
    claims["exp"] = int((timezone.now() - timedelta(minutes=1)).timestamp())
    expired = jwt.encode(claims, settings.JWT_SIGNING_KEY, algorithm="HS256")
    r = Api(expired).get("/me")
    assert r.status_code == 401 and r.json()["error"]["code"] == "SESSION_EXPIRED"


def test_forged_token_rejected():
    api, tokens = sign_in(new_phone(), purpose="register")
    claims = jwt.decode(tokens["accessToken"], settings.JWT_SIGNING_KEY, algorithms=["HS256"])
    forged = jwt.encode(claims, "not-the-key-at-all-not-the-key-at-all", algorithm="HS256")
    assert Api(forged).get("/me").status_code == 401


def test_suspended_employee_is_locked_out(biz):
    cashier, emp = biz.add("CASHIER")
    biz.owner.patch(f"/employees/{emp['id']}", {"status": "SUSPENDED"})
    assert cashier.get("/me").status_code == 401  # sessions revoked at once
    r = Api().post("/auth/login", {"phone": emp["phone"], "deviceId": "d"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "ACCOUNT_LOCKED"


def test_notification_settings_security_always_on(biz):
    r = biz.owner.patch("/me/notification-settings", {"paymentSuccess": False, "security": False})
    assert r.status_code == 200
    assert r.json()["paymentSuccess"] is False and r.json()["security"] is True


def test_configured_throttle_rates_parse():
    from django.conf import settings

    from common.throttling import SimpleRateThrottle

    t = SimpleRateThrottle.__new__(SimpleRateThrottle)
    for rate in settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"].values():
        n, secs = t.parse_rate(rate)
        assert n > 0 and secs > 0
    assert t.parse_rate("5/10min") == (5, 600)
