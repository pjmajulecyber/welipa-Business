"""
Tap to Pay through a certified SoftPOS partner. The backend never reads a card: it starts a session
and verifies the SDK's opaque result with the acquirer. Lipa's adapter is pending documentation and
access, so only the sandbox (simulated acquirer) can complete a card payment here.
"""

from datetime import timedelta

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.payments.models import Payment

from .conftest import activate_tap_to_pay, card

pytestmark = pytest.mark.django_db


def test_incompatible_device_cannot_take_cards(biz):
    caps = {m["method"]: m for m in biz.owner.get("/capabilities", {"branchId": biz.branch_id}).json()["methods"]}
    assert caps["CARD_SOFTPOS"]["available"] is False and caps["CARD_SOFTPOS"]["reason"] == "DEVICE_NOT_ELIGIBLE"
    r = card(biz)
    assert r.status_code == 409 and r.json()["error"]["code"] == "DEVICE_NOT_ELIGIBLE"


def test_session_then_approved_result(biz):
    activate_tap_to_pay(biz)
    r = card(biz)
    assert r.status_code == 201, r.json()
    p = r.json()
    assert p["status"] == "INITIATED" and p["softposSession"].startswith("sps_demo_") and p["reference"].startswith("DEMO-")
    got = biz.owner.post(f"/payments/{p['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.4242"}).json()
    assert got["status"] == "SUCCESSFUL" and got["verification"]["source"] == "ACQUIRER_RESPONSE"
    assert got["customer"]["cardScheme"] == "VISA" and got["customer"]["cardLast4"] == "4242"
    assert got["acquirerReference"].startswith("DEMO-AUTH") and got["receiptId"]
    assert got["softposSession"] is None


def test_declined_card(biz):
    activate_tap_to_pay(biz)
    p = card(biz).json()
    got = biz.owner.post(f"/payments/{p['id']}/softpos-result", {"sdkResultToken": "demo-sdk.MASTERCARD.0002"}).json()
    assert got["status"] == "FAILED" and got["failureCode"] == "CARD_DECLINED" and got["receiptId"] is None


def test_unverifiable_result_is_failure_without_money(biz):
    activate_tap_to_pay(biz)
    p = card(biz).json()
    got = biz.owner.post(f"/payments/{p['id']}/softpos-result", {"sdkResultToken": "made-up"}).json()
    assert got["status"] == "FAILED" and got["failureCode"] == "INVALID_RESULT"


def test_acquirer_timeout_is_unknown_then_resolved_by_query(biz):
    activate_tap_to_pay(biz)
    p = card(biz).json()
    got = biz.owner.post(f"/payments/{p['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.0005"}).json()
    assert got["status"] == "PENDING" and got["internalStatus"] == "UNKNOWN" and not got["verification"]["verified"]
    # Submitting again never authorises twice.
    again = biz.owner.post(f"/payments/{p['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.0005"}).json()
    assert again["internalStatus"] == "UNKNOWN"
    got = biz.owner.post(f"/payments/{p['id']}/requery").json()
    assert got["status"] == "SUCCESSFUL"


def test_unknown_card_payment_goes_to_reconciliation_after_window(biz):
    activate_tap_to_pay(biz)
    p = card(biz).json()
    biz.owner.post(f"/payments/{p['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.0005"})
    Payment.objects.filter(id=p["id"]).update(
        created_at=timezone.now() - timedelta(hours=1), next_check_at=timezone.now() + timedelta(hours=1)
    )
    from apps.reconciliation.services import run

    run(biz.merchant)
    exc = biz.owner.get("/reconciliation/exceptions").json()
    assert any(e["paymentId"] == p["id"] and e["type"] == "MISSING_CONFIRMATION" for e in exc)


def test_cancel_before_tap(biz):
    activate_tap_to_pay(biz)
    p = card(biz).json()
    got = biz.owner.post(f"/payments/{p['id']}/cancel").json()
    assert got["status"] == "CANCELLED"
    r = biz.owner.post(f"/payments/{p['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.4242"}).json()
    assert r["status"] == "CANCELLED"


def test_session_timeout_expires(biz):
    activate_tap_to_pay(biz)
    p = card(biz).json()
    Payment.objects.filter(id=p["id"]).update(expires_at=timezone.now() - timedelta(seconds=1))
    r = biz.owner.post(f"/payments/{p['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.4242"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "PAYMENT_EXPIRED"


def test_result_token_cannot_be_replayed_on_another_payment(biz):
    activate_tap_to_pay(biz)
    a = card(biz).json()
    b = card(biz).json()
    biz.owner.post(f"/payments/{a['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.4242"})
    r = biz.owner.post(f"/payments/{b['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.4242"})
    assert r.status_code == 409


def test_no_card_data_fields_accepted_or_stored(biz):
    activate_tap_to_pay(biz)
    p = card(biz).json()
    r = biz.owner.post(
        f"/payments/{p['id']}/softpos-result",
        {"sdkResultToken": "demo-sdk.VISA.4242", "pan": "4242424242424242", "cvv": "123", "pin": "1234"},
    )
    assert r.status_code == 200
    from apps.payments.models import ProviderEvent

    stored = str(list(ProviderEvent.objects.filter(payment_id=p["id"]).values()))
    for s in ("4242424242424242", "'123'", "1234", "demo-sdk.VISA.4242"):
        assert s not in stored
    fields = {f.name for f in Payment._meta.get_fields()}
    assert not fields & {"pan", "card_number", "cvv", "pin", "expiry"}


@override_settings(SANDBOX_PROVIDERS_ENABLED=False)
def test_lipa_is_integration_pending_without_sandbox(biz):
    caps = {m["method"]: m for m in biz.owner.get("/capabilities", {"branchId": biz.branch_id}).json()["methods"]}
    assert caps["CARD_SOFTPOS"]["available"] is False
    assert caps["CARD_SOFTPOS"]["reason"] in ("INTEGRATION_PENDING", "DEVICE_NOT_ELIGIBLE")


def test_lipa_adapter_never_pretends():
    from integrations.base.adapters import IntegrationPending
    from integrations.lipa.adapter import LipaSoftPosAdapter

    a = LipaSoftPosAdapter(sandbox=True)
    for call in (
        lambda: a.create_session(None, None),
        lambda: a.verify_result(None, "t", None),
        lambda: a.query(None, None),
        lambda: a.register_device(None, "x", None),
    ):
        with pytest.raises(IntegrationPending):
            call()


def test_same_demo_card_twice_with_per_tap_tokens(biz):
    activate_tap_to_pay(biz)
    a = card(biz).json()
    b = card(biz).json()
    ra = biz.owner.post(f"/payments/{a['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.4242.tap1"}).json()
    rb = biz.owner.post(f"/payments/{b['id']}/softpos-result", {"sdkResultToken": "demo-sdk.VISA.4242.tap2"}).json()
    assert ra["status"] == rb["status"] == "SUCCESSFUL" and rb["customer"]["cardLast4"] == "4242"
