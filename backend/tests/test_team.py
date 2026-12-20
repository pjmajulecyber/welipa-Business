import pytest

from .conftest import new_phone

pytestmark = pytest.mark.django_db


def test_invite_and_sign_in(biz):
    api, emp = biz.add("CASHIER")
    assert emp["status"] == "INVITED" and emp["permissions"] == ["ACCEPT_PAYMENTS", "VIEW_OWN_TRANSACTIONS"]
    me = api.get("/me").json()
    assert me["employee"]["status"] == "ACTIVE" and me["activeBranchId"] == biz.branch_id


def test_cashier_cannot_manage_team(biz):
    cashier, _ = biz.add("CASHIER")
    r = cashier.post(
        "/employees",
        {"firstName": "A", "lastName": "B", "phone": new_phone(), "email": None, "role": "CASHIER", "branchIds": [biz.branch_id]},
    )
    assert r.status_code == 403
    assert cashier.get("/employees").status_code == 403
    assert cashier.get("/activity").status_code == 403


def test_owner_role_cannot_be_assigned_or_changed(biz):
    r = biz.owner.post(
        "/employees", {"firstName": "A", "lastName": "B", "phone": new_phone(), "email": None, "role": "OWNER", "branchIds": []}
    )
    assert r.status_code == 422
    owner_id = biz.owner.get("/me").json()["employee"]["id"]
    admin, _ = biz.add("ADMIN")
    assert admin.patch(f"/employees/{owner_id}", {"status": "SUSPENDED"}).status_code == 403


def test_cannot_change_own_access(biz):
    admin, emp = biz.add("ADMIN")
    assert admin.patch(f"/employees/{emp['id']}", {"role": "CASHIER"}).status_code == 403


def test_no_privilege_escalation_through_custom_roles(biz):
    admin, _ = biz.add("ADMIN")
    r = admin.post("/roles", {"name": "Payout manager", "baseRole": "ADMIN", "permissions": ["MANAGE_SETTLEMENT_ACCOUNTS"]})
    assert r.status_code == 422
    r = admin.post("/roles", {"name": "Lead cashier", "baseRole": "CASHIER", "permissions": ["ACCEPT_PAYMENTS", "ISSUE_REFUNDS"]})
    assert r.status_code == 422  # a custom role only narrows its base role
    r = biz.owner.post("/roles", {"name": "Auditor", "baseRole": "ACCOUNTANT", "permissions": ["VIEW_ALL_TRANSACTIONS", "VIEW_REPORTS"]})
    assert r.status_code == 201
    role_id = r.json()["id"]
    r = biz.owner.post(
        "/employees",
        {
            "firstName": "Aud",
            "lastName": "It",
            "phone": new_phone(),
            "email": None,
            "role": "ACCOUNTANT",
            "customRoleId": role_id,
            "branchIds": [],
        },
    )
    assert r.status_code == 201 and r.json()["permissions"] == ["VIEW_ALL_TRANSACTIONS", "VIEW_REPORTS"]


def test_branch_manager_cannot_grant_admin(biz):
    mgr, _ = biz.add("BRANCH_MANAGER")
    # Branch managers have no MANAGE_TEAM at all.
    r = mgr.post("/employees", {"firstName": "A", "lastName": "B", "phone": new_phone(), "email": None, "role": "ADMIN", "branchIds": []})
    assert r.status_code == 403


def test_duplicate_phone_conflicts(biz, other_biz):
    _, emp = biz.add("CASHIER")
    r = other_biz.owner.post(
        "/employees",
        {"firstName": "A", "lastName": "B", "phone": emp["phone"], "email": None, "role": "CASHIER", "branchIds": [other_biz.branch_id]},
    )
    assert r.status_code == 409


def test_suspension_revokes_sessions_and_is_audited(biz):
    cashier, emp = biz.add("CASHIER")
    r = biz.owner.patch(f"/employees/{emp['id']}", {"status": "SUSPENDED"})
    assert r.json()["status"] == "SUSPENDED"
    assert cashier.get("/me").status_code == 401
    acts = biz.owner.get("/activity").json()
    assert any(a["action"] == "TEAM_UPDATED" for a in acts)
    assert any(a["action"] == "SIGNED_IN" for a in acts)


def test_cross_merchant_team_isolation(biz, other_biz):
    _, emp = biz.add("CASHIER")
    assert other_biz.owner.get(f"/employees/{emp['id']}").status_code == 404
    assert other_biz.owner.patch(f"/employees/{emp['id']}", {"status": "SUSPENDED"}).status_code == 404
    assert other_biz.owner.get(f"/branches/{biz.branch_id}").status_code == 404
    assert other_biz.owner.put("/me/active-branch", {"branchId": biz.branch_id}).status_code == 403


def test_device_softpos_activation_sandbox(biz):
    me = biz.owner.get("/me").json()
    r = biz.owner.post(f"/devices/{me['deviceId']}/softpos", {"attestation": "bad"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "DEVICE_NOT_ELIGIBLE"
    r = biz.owner.post(f"/devices/{me['deviceId']}/softpos", {"attestation": "demo-attestation.eligible"})
    assert r.status_code == 200 and r.json()["softpos"] == "ACTIVE" and r.json()["current"] is True
