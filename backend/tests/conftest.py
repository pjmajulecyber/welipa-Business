import itertools
import uuid

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.merchants.models import KybDocument, Merchant

_phones = itertools.count(10000000)


def new_phone() -> str:
    return f"+2547{next(_phones):08d}"


class Api:
    """Thin client speaking the app's contract (JSON, Bearer token, Idempotency-Key)."""

    def __init__(self, token: str | None = None):
        self.c = APIClient()
        self.token = token

    def _h(self, key=None, extra=None):
        h = {}
        if self.token:
            h["HTTP_AUTHORIZATION"] = f"Bearer {self.token}"
        if key:
            h["HTTP_IDEMPOTENCY_KEY"] = key
        if extra:
            h.update(extra)
        return h

    def get(self, path, params=None, **kw):
        return self.c.get(f"/api/v1{path}", params or {}, **self._h(**kw))

    def post(self, path, body=None, key=None, **kw):
        return self.c.post(f"/api/v1{path}", body or {}, format="json", **self._h(key, kw.get("extra")))

    def patch(self, path, body=None, **kw):
        return self.c.patch(f"/api/v1{path}", body or {}, format="json", **self._h())

    def put(self, path, body=None, **kw):
        return self.c.put(f"/api/v1{path}", body or {}, format="json", **self._h())


def sign_in(phone: str, device: str = "device-1", purpose="login") -> tuple[Api, dict]:
    api = Api()
    if purpose == "register":
        r = api.post("/auth/register", {"phone": phone, "language": "en"})
    else:
        r = api.post("/auth/login", {"phone": phone, "deviceId": device})
    assert r.status_code == 200, r.json()
    v = api.post("/auth/verify-phone", {"challengeId": r.json()["challengeId"], "code": "123456"})
    assert v.status_code == 200, v.json()
    tokens = v.json()["tokens"]
    return Api(tokens["accessToken"]), tokens


def approve(m: Merchant):
    from apps.merchants import services

    for t in KybDocument.Type.values:
        KybDocument.objects.update_or_create(merchant=m, type=t, defaults={"status": "ACCEPTED", "submitted_at": timezone.now()})
    if m.status == "REGISTERED":
        services.transition(m, "UNDER_REVIEW")
    services.transition(m, "APPROVED")
    m.refresh_from_db()
    return m


class Biz:
    """An onboarded merchant with an owner session."""

    def __init__(self, approved=True, name="Mama Mboga Ltd"):
        self.owner_phone = new_phone()
        self.owner, self.tokens = sign_in(self.owner_phone, purpose="register")
        r = self.owner.post(
            "/merchant",
            {
                "legalName": name,
                "tradingName": name.split()[0],
                "category": "RETAIL",
                "country": "KE",
                "city": "Nairobi",
                "address": "Moi Avenue 1",
                "ownerFirstName": "Achieng",
                "ownerLastName": "Otieno",
            },
        )
        assert r.status_code == 201, r.json()
        self.merchant = Merchant.objects.get(id=r.json()["id"])
        self.branch_id = self.owner.get("/branches").json()[0]["id"]
        if approved:
            approve(self.merchant)
        me = self.owner.get("/me").json()
        self.owner_device = me["deviceId"]

    def add(self, role: str, branch_ids=None, device=None):
        phone = new_phone()
        r = self.owner.post(
            "/employees",
            {
                "firstName": role.title(),
                "lastName": "Staff",
                "phone": phone,
                "email": None,
                "role": role,
                "branchIds": branch_ids if branch_ids is not None else ([] if role in ("ADMIN", "ACCOUNTANT") else [self.branch_id]),
            },
        )
        assert r.status_code == 201, r.json()
        api, _ = sign_in(phone, device or f"dev-{uuid.uuid4().hex[:6]}")
        return api, r.json()

    def mm_payment(self, api=None, amount="1500.00", phone="+254712345678", key=None, provider="mpesa-ke"):
        api = api or self.owner
        return api.post(
            "/payments",
            {
                "method": "MOBILE_MONEY",
                "providerId": provider,
                "customerPhone": phone,
                "amount": amount,
                "currency": "KES",
                "branchId": self.branch_id,
                "description": "Groceries",
            },
            key=key or uuid.uuid4().hex,
        )


@pytest.fixture
def biz(db):
    return Biz()


@pytest.fixture
def other_biz(db):
    return Biz(name="Duka Kuu Ltd")


def age(payment_id, seconds: int):
    """Move a payment's clock back (simulated providers answer after a few seconds)."""
    from datetime import timedelta

    from apps.payments.models import Payment

    Payment.objects.filter(id=payment_id).update(
        created_at=timezone.now() - timedelta(seconds=seconds), next_check_at=timezone.now() - timedelta(seconds=1)
    )


def paid(b: "Biz", amount="1000.00", api=None, phone="+254711000100") -> dict:
    """A verified sandbox (simulated) M-Pesa payment: the simulated customer answers after a few seconds."""
    r = b.mm_payment(api=api, amount=amount, phone=phone)
    assert r.status_code == 201, r.json()
    pid = r.json()["id"]
    age(pid, 30)
    got = (api or b.owner).get(f"/payments/{pid}").json()
    assert got["status"] == "SUCCESSFUL", got
    return got


def activate_tap_to_pay(b: "Biz", api=None):
    api = api or b.owner
    me = api.get("/me").json()
    r = api.post(f"/devices/{me['deviceId']}/softpos", {"attestation": "demo-attestation.eligible"})
    assert r.status_code == 200, r.json()


def card(b: "Biz", api=None, amount="2500.00", key=None):
    api = api or b.owner
    return api.post(
        "/payments",
        {"method": "CARD_SOFTPOS", "amount": amount, "currency": "KES", "branchId": b.branch_id, "description": None},
        key=key or uuid.uuid4().hex,
    )
