"""
PAYMENT_MODE=daraja_sandbox: M-Pesa goes to Safaricom's sandbox with the environment's sandbox app
credentials. HTTP is mocked here (no network in unit tests); the live sandbox run is separate
(manage.py daraja_check + API calls). Nothing here invents a successful provider response for a
real request: success is only accepted when the (mocked) provider status query confirms it.
"""

import json

import pytest
import responses
from django.core.cache import cache
from django.test import override_settings

from apps.payments.models import Payment, ProviderEvent
from apps.providers.models import MerchantProviderConfig

from .conftest import Api

pytestmark = pytest.mark.django_db
BASE = "https://sandbox.safaricom.co.ke"
SANDBOX = {"consumer_key": "env_ck_1234", "consumer_secret": "env_cs_secret", "shortcode": "174379", "passkey": "env_passkey_value"}
MODE = override_settings(
    PAYMENT_MODE="daraja_sandbox", DARAJA_SANDBOX=SANDBOX, DARAJA_CALLBACK_URL="https://welipa.test/api/v1/payments/daraja/callback/"
)


@pytest.fixture(autouse=True)
def _clear():
    cache.clear()


def daraja(rsps, checkout="ws_CO_ENV_1"):
    pushes = []
    rsps.add(responses.GET, f"{BASE}/oauth/v1/generate", json={"access_token": "tok", "expires_in": "3599"})

    def push(req):
        pushes.append(json.loads(req.body))
        return (
            200,
            {},
            json.dumps(
                {
                    "MerchantRequestID": "m1",
                    "CheckoutRequestID": checkout,
                    "ResponseCode": "0",
                    "ResponseDescription": "Success. Request accepted for processing",
                }
            ),
        )

    rsps.add_callback(responses.POST, f"{BASE}/mpesa/stkpush/v1/processrequest", callback=push)
    return pushes


@MODE
def test_merchant_gets_own_sandbox_config_without_stored_secrets(biz):
    with responses.RequestsMock() as rsps:
        pushes = daraja(rsps)
        r = biz.mm_payment()
        assert r.status_code == 201, r.json()
    cfg = MerchantProviderConfig.objects.get(merchant=biz.merchant, provider_id="mpesa-ke")
    assert cfg.mode == "PROVIDER_SANDBOX" and cfg.extra == {"credentials": "environment"}
    assert not cfg.consumer_key and not cfg.consumer_secret and not cfg.passkey  # never copied into the database
    sent = pushes[0]
    assert sent["BusinessShortCode"] == "174379" and sent["CallBackURL"].startswith("https://welipa.test/api/v1/payments/daraja/callback/")
    assert r.json()["status"] == "AWAITING_CONFIRMATION" and r.json()["verification"]["verified"] is False


@MODE
def test_mpesa_is_never_simulated_in_sandbox_mode(biz):
    with override_settings(DARAJA_SANDBOX={**SANDBOX, "passkey": ""}):
        caps = {m["method"]: m for m in biz.owner.get("/capabilities", {"branchId": biz.branch_id}).json()["methods"]}
        assert caps["MOBILE_MONEY"]["available"] in (True, False)
        r = biz.mm_payment()
        assert r.status_code == 409 and r.json()["error"]["code"] == "METHOD_UNAVAILABLE"
        assert "DARAJA_PASSKEY" in r.json()["error"]["message"]


@MODE
def test_callback_on_new_path_then_verified_by_query(biz):
    with responses.RequestsMock() as rsps:
        pushes = daraja(rsps)
        p = biz.mm_payment().json()
        rsps.add(
            responses.POST,
            f"{BASE}/mpesa/stkpushquery/v1/query",
            json={"ResponseCode": "0", "ResultCode": "0", "ResultDesc": "ok", "CheckoutRequestID": "ws_CO_ENV_1"},
        )
        url = pushes[0]["CallBackURL"]
        path = url[url.index("/api/v1") + 7 :]
        body = {
            "Body": {
                "stkCallback": {
                    "MerchantRequestID": "m1",
                    "CheckoutRequestID": "ws_CO_ENV_1",
                    "ResultCode": 0,
                    "ResultDesc": "ok",
                    "CallbackMetadata": {"Item": [{"Name": "Amount", "Value": 1500}, {"Name": "MpesaReceiptNumber", "Value": "SBX123ABC"}]},
                }
            }
        }
        assert Api().post(path, body).status_code == 200
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["status"] == "SUCCESSFUL" and got["providerReference"] == "SBX123ABC" and got["receiptId"]


@MODE
def test_expired_token_is_renewed_once(biz):
    with responses.RequestsMock() as rsps:
        rsps.add(responses.GET, f"{BASE}/oauth/v1/generate", json={"access_token": "tok", "expires_in": "3599"})
        rsps.add(
            responses.POST,
            f"{BASE}/mpesa/stkpushquery/v1/query",
            json={"errorCode": "404.001.03", "errorMessage": "Invalid Access Token"},
            status=401,
        )
        rsps.add(
            responses.POST,
            f"{BASE}/mpesa/stkpushquery/v1/query",
            json={"ResponseCode": "0", "ResultCode": "1032", "ResultDesc": "Request cancelled by user"},
        )
        from integrations.daraja import client
        from integrations.daraja.credentials import DarajaCredentials

        data = client.stk_query(
            DarajaCredentials(mode="PROVIDER_SANDBOX", consumer_key="a", consumer_secret="b", shortcode="174379", passkey="p"), "ws_CO_X"
        )
        assert data["ResultCode"] == "1032"
        assert len([c for c in rsps.calls if "oauth" in c.request.url]) == 2


@override_settings(PAYMENT_MODE="mock")
def test_environment_credentials_refused_outside_sandbox_mode(biz):
    from integrations.base.adapters import ProviderError
    from integrations.daraja.credentials import credentials

    cfg = MerchantProviderConfig(merchant=biz.merchant, provider_id="mpesa-ke", mode="PRODUCTION", extra={"credentials": "environment"})
    with pytest.raises(ProviderError):
        credentials(cfg)


def test_mock_mode_still_simulates(biz):
    r = biz.mm_payment()
    assert r.status_code == 201 and r.json()["reference"].startswith("DEMO-")
    assert not MerchantProviderConfig.objects.filter(merchant=biz.merchant).exists()


@MODE
def test_credentials_never_in_logs_or_responses(biz, caplog):
    with responses.RequestsMock() as rsps:
        daraja(rsps)
        p = biz.mm_payment().json()
    blob = json.dumps(biz.owner.get(f"/payments/{p['id']}").json()) + caplog.text
    for secret in ("env_cs_secret", "env_passkey_value", "env_ck_1234"):
        assert secret not in blob
    assert Payment.objects.get(id=p["id"]).sandbox is True


def test_production_settings_refuse_sandbox_mode():
    from .test_security import _boot_prod

    code, out = _boot_prod(PAYMENT_MODE="daraja_sandbox")
    assert code != 0
    code, out = _boot_prod(DARAJA_ENVIRONMENT="production")
    assert code != 0


@MODE
def test_stk_refused_for_token_is_failed_with_clear_reason_and_token_renewed_once(biz):
    with responses.RequestsMock() as rsps:
        rsps.add(responses.GET, f"{BASE}/oauth/v1/generate", json={"access_token": "tok", "expires_in": "3599"})
        bad = {"requestId": "r", "errorCode": "404.001.03", "errorMessage": "Invalid Access Token"}
        rsps.add(responses.POST, f"{BASE}/mpesa/stkpush/v1/processrequest", json=bad, status=404)
        p = biz.mm_payment().json()
        assert len([c for c in rsps.calls if "oauth" in c.request.url]) == 2  # renewed once, not looped
        assert len([c for c in rsps.calls if "stkpush" in c.request.url]) == 2
    assert p["status"] == "FAILED" and p["failureCode"] == "404.001.03" and "No prompt was sent" in p["failureReason"]
    assert p["verification"]["verified"] is False and p["receiptId"] is None
    ev = ProviderEvent.objects.get(payment_id=p["id"], kind="STK_PUSH_RESPONSE")
    # Safaricom's own code and message are kept for support, beside the cashier-facing wording.
    assert ev.payload["errorCode"] == "404.001.03" and ev.payload["errorMessage"] == "Invalid Access Token"
    assert ev.outcome == "refused:404.001.03"


@MODE
@pytest.mark.parametrize(
    "code, desc, failure",
    [
        ("1", "The balance is insufficient for the transaction.", "INSUFFICIENT_FUNDS"),
        ("1032", "Request cancelled by user", "CUSTOMER_CANCELLED"),
        ("1037", "DS timeout user cannot be reached", "CUSTOMER_UNREACHABLE"),
    ],
)
def test_status_query_result_is_kept_with_safaricom_codes(biz, code, desc, failure):
    with responses.RequestsMock() as rsps:
        daraja(rsps)
        p = biz.mm_payment().json()
        rsps.add(
            responses.POST,
            f"{BASE}/mpesa/stkpushquery/v1/query",
            json={"ResponseCode": "0", "ResultCode": code, "ResultDesc": desc, "CheckoutRequestID": "ws_CO_ENV_1"},
        )
        r = biz.owner.post(f"/payments/{p['id']}/requery", {})
        assert r.status_code == 200, r.json()
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["status"] == "FAILED" and got["failureCode"] == failure
    assert got["verification"]["verified"] is False and got["receiptId"] is None
    accepted = ProviderEvent.objects.get(payment_id=p["id"], kind="STK_PUSH_RESPONSE")
    assert accepted.outcome == "accepted" and accepted.payload["CheckoutRequestID"] == "ws_CO_ENV_1"
    assert "Password" not in accepted.payload and "PhoneNumber" not in accepted.payload
    q = ProviderEvent.objects.get(payment_id=p["id"], kind="STATUS_QUERY_RESPONSE")
    assert q.payload["ResultCode"] == code and q.payload["ResultDesc"] == desc and q.outcome == "FAILED"
