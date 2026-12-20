import uuid

import pytest
from django.test import override_settings

from apps.administration.services import create_admin
from apps.audit.models import AuditLog
from common import totp

from .conftest import Api, Biz, card, new_phone, paid

pytestmark = pytest.mark.django_db
PASSWORD = "correct horse battery staple"


def admin_api(roles=("SUPERADMIN",)) -> Api:
    phone = new_phone()
    u, secret = create_admin(phone, PASSWORD, list(roles))
    api = Api()
    ch = api.post("/admin/auth/login", {"phone": phone, "password": PASSWORD}).json()
    r = api.post("/admin/auth/mfa", {"challengeId": ch["challengeId"], "code": totp.now_code(secret)})
    assert r.status_code == 200, r.json()
    return Api(r.json()["tokens"]["accessToken"])


# ------------------------------------------------------------ merchant isolation


def test_cross_merchant_payment_access_is_not_found(biz, other_biz):
    p = paid(biz)
    for path in (f"/payments/{p['id']}", f"/receipts/{p['receiptId']}", f"/receipts/{p['receiptId']}/pdf"):
        assert other_biz.owner.get(path).status_code == 404
    assert other_biz.owner.post(f"/payments/{p['id']}/refunds", {"amount": "1.00", "reason": "Steal"}, key="k").status_code == 404
    assert other_biz.owner.post(f"/payments/{p['id']}/requery").status_code == 404
    listed = other_biz.owner.get("/payments").json()
    assert all(i["id"] != p["id"] for i in listed["items"])


def test_cannot_collect_into_another_merchants_branch(biz, other_biz):
    r = other_biz.owner.post(
        "/payments",
        {
            "method": "MOBILE_MONEY",
            "providerId": "mpesa-ke",
            "customerPhone": "+254712345678",
            "amount": "10.00",
            "currency": "KES",
            "branchId": biz.branch_id,
            "description": None,
        },
        key=uuid.uuid4().hex,
    )
    assert r.status_code in (403, 404)


def test_idempotency_keys_are_scoped_per_merchant(biz, other_biz):
    key = uuid.uuid4().hex
    a = biz.mm_payment(key=key)
    b = other_biz.mm_payment(key=key)
    assert a.status_code == b.status_code == 201 and a.json()["id"] != b.json()["id"]


# ------------------------------------------------------------ roles


def test_cashier_sees_only_own_payments_and_cannot_refund(biz):
    cashier, _ = biz.add("CASHIER")
    owners = paid(biz, phone="+254711000600")
    mine = paid(biz, api=cashier, phone="+254711000700")
    ids = [i["id"] for i in cashier.get("/payments").json()["items"]]
    assert mine["id"] in ids and owners["id"] not in ids
    assert cashier.get(f"/payments/{owners['id']}").status_code == 404
    r = cashier.post(f"/payments/{mine['id']}/refunds", {"amount": "1.00", "reason": "Refund me"}, key=uuid.uuid4().hex)
    assert r.status_code == 403
    for path in ("/reports/sales", "/reconciliation/exceptions", "/settlements", "/employees", "/activity"):
        assert cashier.get(path).status_code == 403, path
    d = cashier.get("/dashboard").json()
    assert d["awaitingSettlement"] == "0.00" and d["lastSettlement"] is None  # real figure withheld (contract needs a value)
    assert biz.owner.get("/dashboard").json()["awaitingSettlement"] != "0.00"


def test_cashier_cannot_collect_at_unassigned_branch(biz):
    other = biz.owner.post(
        "/branches",
        {
            "name": "Westlands",
            "address": "Waiyaki Way",
            "city": "Nairobi",
            "phone": None,
            "managerId": None,
            "enabledMethods": ["MOBILE_MONEY"],
            "status": "ACTIVE",
        },
    ).json()
    cashier, _ = biz.add("CASHIER")
    r = cashier.post(
        "/payments",
        {
            "method": "MOBILE_MONEY",
            "providerId": "mpesa-ke",
            "customerPhone": "+254712345678",
            "amount": "10.00",
            "currency": "KES",
            "branchId": other["id"],
            "description": None,
        },
        key=uuid.uuid4().hex,
    )
    assert r.status_code == 403


def test_accountant_cannot_take_payments_or_manage_settlement_accounts(biz):
    acct, _ = biz.add("ACCOUNTANT")
    assert acct.get("/settlements").status_code == 200
    assert biz.mm_payment(api=acct).status_code == 403
    assert (
        acct.post(
            "/settlement-accounts", {"kind": "BANK", "institution": "KCB", "accountName": "X", "accountNumber": "1234567890"}
        ).status_code
        == 403
    )


def test_admin_role_cannot_change_settlement_accounts(biz):
    adm, _ = biz.add("ADMIN")
    r = adm.post("/settlement-accounts", {"kind": "BANK", "institution": "KCB", "accountName": "X", "accountNumber": "1234567890"})
    assert r.status_code == 403


# ------------------------------------------------------------ admin API


def test_merchant_tokens_cannot_use_admin_api(biz):
    assert biz.owner.get("/admin/dashboard").status_code == 401
    assert biz.owner.get("/admin/merchants").status_code == 401


def test_admin_tokens_cannot_act_as_merchant():
    a = admin_api()
    assert a.get("/me").status_code in (401, 403)


def test_admin_login_needs_password_and_totp():
    phone = new_phone()
    _, secret = create_admin(phone, PASSWORD, ["SUPPORT"])
    api = Api()
    assert api.post("/admin/auth/login", {"phone": phone, "password": "wrong password!!"}).status_code == 401
    ch = api.post("/admin/auth/login", {"phone": phone, "password": PASSWORD}).json()
    assert "tokens" not in ch
    for _ in range(5):
        api.post("/admin/auth/mfa", {"challengeId": ch["challengeId"], "code": "000000"})
    # Locked after five wrong codes, even with the right one.
    assert api.post("/admin/auth/mfa", {"challengeId": ch["challengeId"], "code": totp.now_code(secret)}).status_code == 400
    assert AuditLog.objects.filter(action="admin.mfa_failed").count() == 5


def test_admin_roles_are_least_privilege():
    support = admin_api(("SUPPORT",))
    assert support.get("/admin/dashboard").status_code == 200
    assert support.get("/admin/merchants").status_code == 403
    assert support.get("/admin/audit-logs").status_code == 403


def test_admin_kyb_review_and_approval_flow_is_audited():
    b = Biz(approved=False)
    for t in ("CERTIFICATE_OF_INCORPORATION", "BUSINESS_PERMIT", "TAX_CERTIFICATE", "OWNER_ID", "PROOF_OF_ADDRESS"):
        b.owner.post("/merchant/kyb/documents", {"type": t, "uri": "file:///d.pdf", "fileName": "d.pdf"})
    b.owner.post("/merchant/kyb/submit")
    compliance = admin_api(("COMPLIANCE",))
    mid = str(b.merchant.id)
    r = compliance.post(f"/admin/merchants/{mid}/status", {"action": "approve"})
    assert r.status_code == 409  # documents not reviewed yet
    for t in ("CERTIFICATE_OF_INCORPORATION", "BUSINESS_PERMIT", "TAX_CERTIFICATE", "OWNER_ID", "PROOF_OF_ADDRESS"):
        assert compliance.post(f"/admin/merchants/{mid}/documents/{t}/review", {"decision": "ACCEPT"}).status_code == 200
    r = compliance.post(f"/admin/merchants/{mid}/status", {"action": "approve"})
    assert r.status_code == 200, r.json()
    assert b.owner.get("/merchant").json()["kybStatus"] == "VERIFIED"
    assert AuditLog.objects.filter(action__startswith="kyb.document_accept").count() == 5
    # Suspension ends the merchant's sessions at once.
    assert compliance.post(f"/admin/merchants/{mid}/status", {"action": "suspend"}).status_code == 422  # reason required
    compliance.post(f"/admin/merchants/{mid}/status", {"action": "suspend", "reason": "Fraud review"})
    assert b.owner.get("/me").status_code == 401


def test_provider_cannot_go_live_without_superadmin_and_evidence():
    ops = admin_api(("OPERATIONS",))
    r = ops.patch("/admin/providers/mpesa-ke", {"status": "LIVE", "productionApproved": True, "approvalNote": "Go-live letter"})
    assert r.status_code == 403
    sa = admin_api()
    assert sa.patch("/admin/providers/mpesa-ke", {"status": "LIVE", "productionApproved": True}).status_code == 422
    assert sa.patch("/admin/providers/lipa-ke", {"status": "LIVE", "productionApproved": True, "approvalNote": "x"}).status_code == 409


def test_admin_provider_credentials_are_write_only(biz):
    sa = admin_api()
    r = sa.post(
        f"/admin/merchants/{biz.merchant.id}/provider-configs",
        {
            "providerId": "mpesa-ke",
            "mode": "PROVIDER_SANDBOX",
            "shortcode": "174379",
            "shortcodeType": "PAYBILL",
            "consumerKey": "ck_live_abcdef9876",
            "consumerSecret": "super-secret-value",
            "passkey": "bfb279f9aa9bdbcf158e97dd71a467cd",
        },
    )
    assert r.status_code == 201
    body = r.content.decode() + sa.get(f"/admin/merchants/{biz.merchant.id}/provider-configs").content.decode()
    for s in ("ck_live_abcdef9876", "super-secret-value", "bfb279f9aa9bdbcf158e97dd71a467cd"):
        assert s not in body
    logged = str(list(AuditLog.objects.values_list("data", flat=True)))
    for s in ("ck_live_abcdef9876", "super-secret-value", "bfb279f9aa9bdbcf158e97dd71a467cd"):
        assert s not in logged


# ------------------------------------------------------------ fail-safe production behaviour


@override_settings(SANDBOX_PROVIDERS_ENABLED=False)
def test_without_sandbox_nothing_pretends_to_work(biz):
    caps = biz.owner.get("/capabilities", {"branchId": biz.branch_id}).json()
    assert not any(m["available"] for m in caps["methods"])
    r = biz.mm_payment()
    assert r.status_code == 409 and r.json()["error"]["code"] == "METHOD_UNAVAILABLE"
    assert card(biz).status_code in (409, 403)


def test_production_mode_refused_without_live_approval(biz):
    from apps.providers.models import MerchantProviderConfig, Provider

    Provider.objects.filter(id="mpesa-ke").update(integration="DARAJA")
    MerchantProviderConfig.objects.create(
        merchant=biz.merchant,
        provider_id="mpesa-ke",
        mode="PRODUCTION",
        status="ACTIVE",
        shortcode="600000",
        consumer_key="k",
        consumer_secret="s",
        passkey="p",
    )
    r = biz.mm_payment()
    assert r.status_code == 409 and r.json()["error"]["code"] == "METHOD_UNAVAILABLE"


@override_settings(WELIPA_ENV="production")
def test_provider_sandbox_credentials_refused_in_production(biz):
    from apps.providers.models import MerchantProviderConfig, Provider

    Provider.objects.filter(id="mpesa-ke").update(integration="DARAJA")
    MerchantProviderConfig.objects.create(
        merchant=biz.merchant,
        provider_id="mpesa-ke",
        mode="PROVIDER_SANDBOX",
        status="ACTIVE",
        shortcode="174379",
        consumer_key="k",
        consumer_secret="s",
        passkey="p",
    )
    assert biz.mm_payment().status_code == 409


def _boot_prod(**overrides) -> tuple[int, str]:
    import os
    import subprocess
    import sys

    env = {k: v for k, v in os.environ.items() if not k.startswith(("DJANGO_", "WELIPA_", "OTP_", "PUBLIC_", "SANDBOX_"))}
    env.update(
        {
            "DJANGO_SETTINGS_MODULE": "config.settings.prod",
            "WELIPA_ENV": "production",
            "DJANGO_SECRET_KEY": "s" * 60,
            "JWT_SIGNING_KEY": "j" * 60,
            "FIELD_ENCRYPTION_KEY": "ZGV2LW9ubHktZmllbGQta2V5LWRvLW5vdC11c2UhISE=",
            "DATABASE_URL": "postgres://u@localhost/x",
            "OTP_DELIVERY": "sms",
            "PUBLIC_BASE_URL": "https://api.welipa.example",
            "SANDBOX_PROVIDERS_ENABLED": "true",
        }
    )
    env.update(overrides)
    env = {k: v for k, v in env.items() if v is not None}
    code = "import django; django.setup(); from django.conf import settings; print('SANDBOX', settings.SANDBOX_PROVIDERS_ENABLED, settings.DEV_AUTO_APPROVE_KYB_SECONDS)"
    out = subprocess.run(
        [sys.executable, "-c", code], env=env, capture_output=True, text=True, cwd=os.path.dirname(os.path.dirname(__file__))
    )
    return out.returncode, out.stdout + out.stderr


def test_prod_settings_boot_with_sandbox_forced_off():
    code, out = _boot_prod()
    assert code == 0, out
    assert "SANDBOX False 0" in out  # simulation can never run in production, even if requested


@pytest.mark.parametrize(
    "override",
    [
        {"OTP_DELIVERY": "fixed"},
        {"PUBLIC_BASE_URL": "http://api.welipa.example"},
        {"JWT_SIGNING_KEY": None},
        {"FIELD_ENCRYPTION_KEY": None},
        {"DJANGO_SECRET_KEY": None},
        {"WELIPA_ENV": "development"},
    ],
)
def test_prod_settings_fail_closed(override):
    code, out = _boot_prod(**override)
    assert code != 0, out


# ------------------------------------------------------------ hygiene


def test_errors_never_leak_internals(biz):
    r = biz.owner.get(f"/payments/{uuid.uuid4()}")
    assert r.status_code == 404 and set(r.json()) == {"error"}
    r = Api().get("/me")
    assert r.status_code == 401 and "Traceback" not in r.content.decode()


def test_unknown_routes_are_json_404():
    r = Api().c.get("/api/v1/nope")
    assert r.status_code == 404 and r.json()["error"]["code"] == "NOT_FOUND"


def test_no_pin_fields_anywhere_in_the_schema():
    from django.apps import apps

    for model in apps.get_models():
        for f in model._meta.get_fields():
            n = f.name.lower()
            assert n not in {"pin", "mpesa_pin", "card_pin", "cvv", "cvc", "pan", "card_number"}, f"{model.__name__}.{f.name}"
