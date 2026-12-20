import pytest

from apps.merchants.models import Merchant

from .conftest import Biz, approve, new_phone, sign_in

pytestmark = pytest.mark.django_db


def test_create_merchant_contract_and_main_branch():
    b = Biz(approved=False)
    m = b.owner.get("/merchant").json()
    for k in [
        "id",
        "legalName",
        "tradingName",
        "registrationNumber",
        "taxId",
        "category",
        "country",
        "currency",
        "timeZone",
        "address",
        "city",
        "contactPhone",
        "contactEmail",
        "ownerName",
        "kybStatus",
        "kybNote",
        "createdAt",
    ]:
        assert k in m
    assert m["kybStatus"] == "UNVERIFIED" and m["currency"] == "KES" and m["timeZone"] == "Africa/Nairobi"
    assert m["merchantCode"].startswith("WBM-")
    branches = b.owner.get("/branches").json()
    assert len(branches) == 1 and branches[0]["code"] == "B001"
    assert b.owner.post("/merchant", {}).status_code == 409


def test_tanzania_not_yet_available():
    api, _ = sign_in(new_phone(), purpose="register")
    r = api.post(
        "/merchant",
        {
            "legalName": "Duka",
            "tradingName": "Duka",
            "category": "RETAIL",
            "country": "TZ",
            "city": "Dar",
            "address": "Street 1",
            "ownerFirstName": "A",
            "ownerLastName": "B",
        },
    )
    assert r.status_code == 422


def test_kyb_upload_submit_and_review_flow():
    b = Biz(approved=False)
    kyb = b.owner.get("/merchant/kyb").json()
    assert {d["type"] for d in kyb["documents"]} == {
        "CERTIFICATE_OF_INCORPORATION",
        "BUSINESS_PERMIT",
        "TAX_CERTIFICATE",
        "OWNER_ID",
        "PROOF_OF_ADDRESS",
    }
    assert b.owner.post("/merchant/kyb/submit").status_code == 422  # documents missing
    for d in kyb["documents"]:
        r = b.owner.post("/merchant/kyb/documents", {"type": d["type"], "uri": "file:///doc.pdf", "fileName": "doc.pdf"})
        assert r.status_code == 200
    b.merchant.refresh_from_db()
    assert b.merchant.status == "PENDING_VERIFICATION"
    r = b.owner.post("/merchant/kyb/submit")
    assert r.json()["status"] == "UNDER_REVIEW"
    # Approval needs every document accepted by compliance.
    from apps.merchants import services
    from common.exceptions import ApiError

    b.merchant.refresh_from_db()
    with pytest.raises(ApiError) as e:
        services.transition(b.merchant, "APPROVED")
    assert e.value.code == "CONFLICT" and e.value.details["blockers"]


def test_live_collection_blocked_until_approved():
    b = Biz(approved=False)
    caps = b.owner.get("/capabilities", {"branchId": b.branch_id}).json()
    assert all(m["reason"] == "KYB_REQUIRED" for m in caps["methods"])
    r = b.mm_payment()
    assert r.status_code == 403 and r.json()["error"]["code"] == "KYB_REQUIRED"
    approve(b.merchant)
    caps = b.owner.get("/capabilities", {"branchId": b.branch_id}).json()
    mm = next(m for m in caps["methods"] if m["method"] == "MOBILE_MONEY")
    assert mm["available"] and mm["sandbox"] is True


def test_suspended_and_restricted_merchants(biz):
    from apps.merchants import services

    biz.merchant.restricted = True
    biz.merchant.save()
    caps = {m["method"]: m for m in biz.owner.get("/capabilities", {"branchId": biz.branch_id}).json()["methods"]}
    assert caps["CARD_SOFTPOS"]["reason"] == "NOT_APPROVED" and caps["PAYMENT_LINK"]["reason"] == "NOT_APPROVED"
    assert caps["MOBILE_MONEY"]["available"]
    assert biz.owner.get("/merchant").json()["kybStatus"] == "RESTRICTED"
    services.transition(biz.merchant, Merchant.Status.SUSPENDED, reason="Investigation")
    assert biz.owner.get("/merchant").json()["kybStatus"] == "SUSPENDED"
    assert biz.mm_payment().json()["error"]["code"] == "KYB_REQUIRED"


def test_invalid_status_transition_refused(biz):
    from apps.merchants import services
    from common.exceptions import ApiError

    with pytest.raises(ApiError):
        services.transition(biz.merchant, "REGISTERED")


def test_branches_create_update_and_permissions(biz):
    r = biz.owner.post(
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
    )
    assert r.status_code == 201 and r.json()["code"] == "B002"
    bid = r.json()["id"]
    r = biz.owner.put(
        f"/branches/{bid}",
        {
            "name": "Westlands Mall",
            "address": "Waiyaki Way",
            "city": "Nairobi",
            "phone": None,
            "managerId": None,
            "enabledMethods": [],
            "status": "INACTIVE",
        },
    )
    assert r.json()["status"] == "INACTIVE"
    caps = biz.owner.get("/capabilities", {"branchId": bid}).json()
    assert all(m["reason"] == "BRANCH_DISABLED" for m in caps["methods"])
    cashier, _ = biz.add("CASHIER")
    assert (
        cashier.post("/branches", {"name": "X", "address": "Y", "city": "Z", "enabledMethods": [], "status": "ACTIVE"}).status_code == 403
    )
    assert len(cashier.get("/branches").json()) == 1


def test_update_merchant_requires_manage_business(biz):
    admin, _ = biz.add("ADMIN")
    assert admin.patch("/merchant", {"tradingName": "Hacked"}).status_code == 403
    r = biz.owner.patch("/merchant", {"contactEmail": "owner@example.com"})
    assert r.status_code == 200 and r.json()["contactEmail"] == "owner@example.com"
