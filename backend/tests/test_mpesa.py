"""
M-Pesa (Daraja) against a mocked Safaricom sandbox. No network, no real money.
The merchant has its own PROVIDER_SANDBOX configuration; nothing is global.
"""

import base64
import json
import uuid

import pytest
import requests
import responses
from django.core.cache import cache

from apps.ledger.services import trial_balance
from apps.payments.models import Payment, ProviderEvent
from apps.providers.models import MerchantProviderConfig, Provider

from .conftest import Api

pytestmark = pytest.mark.django_db
BASE = "https://sandbox.safaricom.co.ke"
OAUTH = f"{BASE}/oauth/v1/generate"
STK = f"{BASE}/mpesa/stkpush/v1/processrequest"
QUERY = f"{BASE}/mpesa/stkpushquery/v1/query"


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()


@pytest.fixture
def daraja(biz):
    cfg = MerchantProviderConfig.objects.create(
        merchant=biz.merchant,
        provider_id="mpesa-ke",
        mode="PROVIDER_SANDBOX",
        status="ACTIVE",
        shortcode="174379",
        shortcode_type="PAYBILL",
        consumer_key="ck_test_key_1234",
        consumer_secret="cs_test_secret_5678",
        passkey="pk_test_passkey_abcd",
    )
    Provider.objects.filter(id="mpesa-ke").update(integration="DARAJA")
    return cfg


class Safaricom:
    """Records what we sent and answers like the Daraja sandbox."""

    def __init__(self, rsps, checkout="ws_CO_191220191020363925"):
        self.rsps, self.checkout, self.pushes = rsps, checkout, []
        rsps.add(responses.GET, OAUTH, json={"access_token": "tok123", "expires_in": "3599"})
        rsps.add_callback(responses.POST, STK, callback=self._push)

    def _push(self, req):
        self.pushes.append(json.loads(req.body))
        return (
            200,
            {},
            json.dumps(
                {
                    "MerchantRequestID": "29115-34620561-1",
                    "CheckoutRequestID": self.checkout,
                    "ResponseCode": "0",
                    "ResponseDescription": "Success. Request accepted for processing",
                    "CustomerMessage": "Success. Request accepted for processing",
                }
            ),
        )

    def query_says(self, result_code: str | None, *, processing=False):
        self.rsps.remove(responses.POST, QUERY) if any(m.url == QUERY for m in self.rsps.registered()) else None
        if processing:
            body = {"requestId": "1", "errorCode": "500.001.1001", "errorMessage": "The transaction is being processed"}
            self.rsps.add(responses.POST, QUERY, json=body, status=500)
        else:
            self.rsps.add(
                responses.POST,
                QUERY,
                json={"ResponseCode": "0", "ResultCode": result_code, "ResultDesc": "x", "CheckoutRequestID": self.checkout},
            )

    def callback_path(self):
        url = self.pushes[-1]["CallBackURL"]
        return url[url.index("/api/v1") + len("/api/v1") :]


def stk_callback(checkout, code: int, amount="1500", receipt="NLJ7RT61SV"):
    cb = {"MerchantRequestID": "29115-34620561-1", "CheckoutRequestID": checkout, "ResultCode": code, "ResultDesc": "x"}
    if code == 0:
        cb["CallbackMetadata"] = {
            "Item": [
                {"Name": "Amount", "Value": amount},
                {"Name": "MpesaReceiptNumber", "Value": receipt},
                {"Name": "TransactionDate", "Value": 20191219102115},
                {"Name": "PhoneNumber", "Value": 254708374149},
            ]
        }
    return {"Body": {"stkCallback": cb}}


def provider_post(path, body):
    return Api().post(path, body)


def test_stk_push_request_is_correct_and_ack_is_not_payment(biz, daraja):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        r = biz.mm_payment(phone="+254712345678")
        assert r.status_code == 201, r.json()
        p = r.json()
        sent = mp.pushes[0]
        assert sent["BusinessShortCode"] == "174379" and sent["TransactionType"] == "CustomerPayBillOnline"
        assert sent["PartyA"] == "254712345678" and sent["PhoneNumber"] == "254712345678" and sent["Amount"] == 1500
        assert base64.b64decode(sent["Password"]).decode() == f"174379pk_test_passkey_abcd{sent['Timestamp']}"
        assert sent["CallBackURL"].startswith("http") and f"/payments/daraja/callback/{p['id']}/" in sent["CallBackURL"]
        # Daraja refuses callback URLs containing these words.
        assert not any(w in sent["CallBackURL"].lower() for w in ("mpesa", "m-pesa", "safaricom"))
        assert "PIN" not in json.dumps(sent).upper().replace("PHONENUMBER", "")
        # Accepted for processing ≠ paid.
        assert p["status"] == "AWAITING_CONFIRMATION" and p["verification"]["verified"] is False and p["receiptId"] is None
        assert p["sandbox"] is True and p["reference"].startswith("DEMO-")
        assert rsps.calls[0].request.headers["Authorization"].startswith("Basic ")


def test_success_callback_is_verified_by_query_then_paid(biz, daraja):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        p = biz.mm_payment().json()
        mp.query_says("0")
        r = provider_post(mp.callback_path(), stk_callback(mp.checkout, 0))
        assert r.status_code == 200 and r.json()["ResultCode"] == 0
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["status"] == "SUCCESSFUL" and got["verification"] == {
        "verified": True,
        "verifiedAt": got["verification"]["verifiedAt"],
        "source": "PROVIDER_CALLBACK",
    }
    assert got["providerReference"] == "NLJ7RT61SV" and got["receiptId"] and got["fee"] is not None
    assert got["settlementStatus"] == "UNSETTLED"  # paid ≠ settled
    tb = trial_balance("KES", sandbox=True)
    assert tb["debits"] == tb["credits"] > 0


def test_success_callback_not_paid_if_query_disagrees(biz, daraja):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        p = biz.mm_payment().json()
        mp.query_says("1032")
        provider_post(mp.callback_path(), stk_callback(mp.checkout, 0))
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["status"] == "PENDING" and got["internalStatus"] == "RECONCILING" and got["receiptId"] is None


def test_success_callback_while_query_still_processing_stays_checking(biz, daraja):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        p = biz.mm_payment().json()
        mp.query_says(None, processing=True)
        provider_post(mp.callback_path(), stk_callback(mp.checkout, 0))
        got = biz.owner.get(f"/payments/{p['id']}").json()
        assert got["status"] == "PROCESSING" and not got["verification"]["verified"]
        # The next query confirms: the earlier authentic callback supplies the receipt number.
        mp.query_says("0")
        got = biz.owner.post(f"/payments/{p['id']}/requery").json()
    assert got["status"] == "SUCCESSFUL" and got["providerReference"] == "NLJ7RT61SV"


@pytest.mark.parametrize(
    ("code", "failure"), [(1032, "CUSTOMER_CANCELLED"), (1, "INSUFFICIENT_FUNDS"), (2001, "WRONG_PIN"), (1037, "CUSTOMER_UNREACHABLE")]
)
def test_failure_callbacks(biz, daraja, code, failure):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        p = biz.mm_payment().json()
        provider_post(mp.callback_path(), stk_callback(mp.checkout, code))
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["status"] == "FAILED" and got["failureCode"] == failure and got["receiptId"] is None
    assert got["settlementStatus"] == "NOT_APPLICABLE"


def test_duplicate_callback_counted_once(biz, daraja):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        p = biz.mm_payment().json()
        mp.query_says("0")
        body = stk_callback(mp.checkout, 0)
        path = mp.callback_path()
        assert provider_post(path, body).status_code == 200
        assert provider_post(path, body).status_code == 200
        assert provider_post(path, body).status_code == 200
    ev = ProviderEvent.objects.get(payment_id=p["id"], kind="STK_CALLBACK")
    assert ev.duplicates == 2
    from apps.ledger.models import Journal
    from apps.sales.models import Receipt

    assert Journal.objects.filter(payment_id=p["id"], kind="PAYMENT_CAPTURE").count() == 1
    assert Receipt.objects.filter(payment_id=p["id"]).count() == 1
    assert biz.owner.get(f"/payments/{p['id']}").json()["status"] == "SUCCESSFUL"


def test_missing_callback_resolved_by_status_query(biz, daraja):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        p = biz.mm_payment().json()
        mp.query_says("0")
        got = biz.owner.post(f"/payments/{p['id']}/requery").json()
    # Confirmed by query alone: paid, but the M-Pesa receipt number only comes with a callback.
    assert got["status"] == "SUCCESSFUL" and got["verification"]["source"] == "STATUS_QUERY"


def test_invalid_callback_token_rejected_and_nothing_changes(biz, daraja):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        p = biz.mm_payment().json()
        r = provider_post(f"/callbacks/mpesa/stk/{p['id']}/forged-token", stk_callback(mp.checkout, 0))
        assert r.status_code == 403
        r = provider_post(f"/callbacks/mpesa/stk/{uuid.uuid4()}/x", stk_callback(mp.checkout, 0))
        assert r.status_code == 403
        # Right token, wrong CheckoutRequestID: ignored.
        provider_post(mp.callback_path(), stk_callback("ws_CO_OTHER", 0))
    assert biz.owner.get(f"/payments/{p['id']}").json()["status"] == "AWAITING_CONFIRMATION"
    assert not ProviderEvent.objects.filter(payment_id=p["id"], kind="STK_CALLBACK").exists()


def test_callback_amount_mismatch_goes_to_reconciliation(biz, daraja):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        p = biz.mm_payment().json()
        mp.query_says("0")
        provider_post(mp.callback_path(), stk_callback(mp.checkout, 0, amount="15"))
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["internalStatus"] == "RECONCILING" and got["status"] == "PENDING" and not got["verification"]["verified"]
    exc = biz.owner.get("/reconciliation/exceptions").json()
    assert any(e["type"] == "AMOUNT_MISMATCH" for e in exc)


@pytest.mark.parametrize("phone", ["0712", "0712345678", "+255712345678", "+2547123", "abc"])
def test_invalid_phone_refused_before_any_push(biz, daraja, phone):
    with responses.RequestsMock(assert_all_requests_are_fired=False) as rsps:
        mp = Safaricom(rsps)
        r = biz.mm_payment(phone=phone)
        assert r.status_code == 422 and mp.pushes == []


def test_fractional_amount_refused(biz, daraja):
    r = biz.mm_payment(amount="100.50")
    assert r.status_code == 422


def test_oauth_failure_fails_the_request_clearly(biz, daraja):
    with responses.RequestsMock() as rsps:
        rsps.add(responses.GET, OAUTH, json={"errorMessage": "Invalid credentials"}, status=400)
        p = biz.mm_payment().json()
    assert p["status"] == "FAILED" and p["failureCode"] == "AUTH_FAILED"


def test_timeout_makes_unknown_and_never_pushes_again(biz, daraja):
    with responses.RequestsMock() as rsps:
        rsps.add(responses.GET, OAUTH, json={"access_token": "tok", "expires_in": "3599"})
        rsps.add(responses.POST, STK, body=requests.Timeout("read timeout"))
        key = uuid.uuid4().hex
        p = biz.mm_payment(key=key).json()
        assert p["status"] == "PENDING" and p["internalStatus"] == "UNKNOWN"
        # Retrying the same intent returns the same payment; no second prompt.
        again = biz.mm_payment(key=key).json()
        assert again["id"] == p["id"]
        pushes = [c for c in rsps.calls if c.request.url == STK]
        assert len(pushes) == 1
        # No CheckoutRequestID means nothing to query by: it stays Checking (reconciliation decides).
        got = biz.owner.post(f"/payments/{p['id']}/requery").json()
        assert got["status"] == "PENDING"


def test_idempotency_replay_and_conflict(biz, daraja):
    with responses.RequestsMock() as rsps:
        mp = Safaricom(rsps)
        key = uuid.uuid4().hex
        a = biz.mm_payment(key=key)
        b = biz.mm_payment(key=key)
        assert a.status_code == 201 and b.status_code in (200, 201) and a.json()["id"] == b.json()["id"]
        assert len(mp.pushes) == 1
        c = biz.mm_payment(key=key, amount="2000.00")
        assert c.status_code == 409 and c.json()["error"]["code"] == "CONFLICT"
    assert Payment.objects.filter(merchant=biz.merchant).count() == 1


def test_missing_idempotency_key_refused(biz, daraja):
    r = biz.owner.post(
        "/payments",
        {
            "method": "MOBILE_MONEY",
            "providerId": "mpesa-ke",
            "customerPhone": "+254712345678",
            "amount": "10.00",
            "currency": "KES",
            "branchId": biz.branch_id,
        },
    )
    assert r.status_code == 422


def test_float_amount_refused(biz, daraja):
    r = biz.owner.post(
        "/payments",
        {
            "method": "MOBILE_MONEY",
            "providerId": "mpesa-ke",
            "customerPhone": "+254712345678",
            "amount": 10.5,
            "currency": "KES",
            "branchId": biz.branch_id,
        },
        key="k1",
    )
    assert r.status_code == 422


def test_credentials_are_encrypted_and_never_returned(biz, daraja):
    from django.db import connection

    with connection.cursor() as cur:
        cur.execute("SELECT consumer_secret, passkey FROM providers_merchantproviderconfig WHERE id=%s", [str(daraja.id)])
        secret, passkey = cur.fetchone()
    assert "cs_test_secret_5678" not in secret and "pk_test_passkey_abcd" not in passkey
    masked = daraja.masked()
    assert "cs_test_secret_5678" not in json.dumps(masked) and masked["consumerKey"] == "••••1234"
    with responses.RequestsMock() as rsps:
        Safaricom(rsps)
        p = biz.mm_payment().json()
    blob = json.dumps(biz.owner.get(f"/payments/{p['id']}").json())
    for s in ("cs_test_secret_5678", "pk_test_passkey_abcd", "ck_test_key_1234", "174379pk_test"):
        assert s not in blob


def test_merchant_config_is_per_merchant(biz, other_biz, daraja):
    # Another merchant without its own Daraja config never uses this one's shortcode.
    with responses.RequestsMock(assert_all_requests_are_fired=False) as rsps:
        mp = Safaricom(rsps)
        r = other_biz.mm_payment()
        assert r.status_code == 201 and mp.pushes == []  # simulated, not this merchant's till
        assert r.json()["sandbox"] is True


def test_pending_config_is_not_used(biz, daraja):
    daraja.status = "PENDING"
    daraja.save()
    r = biz.mm_payment()
    assert r.status_code == 409 and r.json()["error"]["code"] == "METHOD_UNAVAILABLE"
