import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import IntegrityError, InternalError, connection, transaction
from django.utils import timezone

from apps.fees.models import FeeRule
from apps.ledger import services as ledger
from apps.ledger.models import Entry, Journal
from apps.payments.models import Payment, Refund
from apps.settlements import services as stl
from apps.settlements.models import Settlement, SettlementAccount

from .conftest import paid

pytestmark = pytest.mark.django_db


def _balanced():
    tb = ledger.trial_balance("KES", sandbox=True)
    return tb["debits"] == tb["credits"]


def test_capture_posts_balanced_double_entry(biz):
    p = paid(biz, "1000.00")
    j = Journal.objects.get(payment_id=p["id"], kind="PAYMENT_CAPTURE")
    debits = sum(e.amount for e in j.entries.filter(side="DEBIT"))
    credits = sum(e.amount for e in j.entries.filter(side="CREDIT"))
    assert debits == credits == Decimal("1000.00") and j.sandbox is True
    assert Decimal(p["fee"]) + Decimal(p["net"]) == Decimal("1000.00")
    assert _balanced()


def test_unbalanced_journal_rejected_by_database(biz):
    a = ledger.account("PROVIDER_CLEARING", "KES", sandbox=True)
    b = ledger.account("MERCHANT_PAYABLE", "KES", merchant=biz.merchant, sandbox=True)
    with pytest.raises(Exception):
        ledger.post(f"test-{uuid.uuid4()}", "ADJUSTMENT", "KES", [(a, "DEBIT", Decimal("10.00")), (b, "CREDIT", Decimal("9.99"))])


def test_unbalanced_rows_rejected_even_bypassing_the_service(biz):
    a = ledger.account("PROVIDER_CLEARING", "KES", sandbox=True)
    with pytest.raises((IntegrityError, InternalError)), transaction.atomic():
        j = Journal.objects.create(reference=f"raw-{uuid.uuid4()}", kind="ADJUSTMENT", currency="KES", sandbox=True)
        Entry.objects.create(journal=j, account=a, side="DEBIT", amount=Decimal("5.00"))
        with connection.cursor() as cur:
            cur.execute("SET CONSTRAINTS ALL IMMEDIATE")


def test_posted_entries_cannot_be_edited_or_deleted(biz):
    p = paid(biz)
    e = Entry.objects.filter(journal__payment_id=p["id"]).first()
    with pytest.raises((IntegrityError, InternalError)), transaction.atomic():
        Entry.objects.filter(pk=e.pk).update(amount=Decimal("1.00"))
    with pytest.raises((IntegrityError, InternalError)), transaction.atomic():
        Entry.objects.filter(pk=e.pk).delete()
    with pytest.raises((IntegrityError, InternalError)), transaction.atomic():
        Journal.objects.filter(pk=e.journal_id).update(memo="edited")


def test_reversal_is_a_new_mirror_journal(biz):
    p = paid(biz)
    j = Journal.objects.get(payment_id=p["id"], kind="PAYMENT_CAPTURE")
    r = ledger.reverse(j, "test correction")
    assert r.kind == "REVERSAL" and r.reverses_id == j.id
    assert _balanced()
    assert ledger.reverse(j, "twice").id == r.id  # idempotent: one reversal per journal


def test_fee_snapshot_never_changes_retroactively(biz):
    p = paid(biz, "1000.00")
    original_fee = p["fee"]
    FeeRule.objects.create(
        name="Negotiated",
        country_id="KE",
        method="MOBILE_MONEY",
        party="WELIPA",
        kind="PERCENT",
        rate=Decimal("0.05"),
        currency="KES",
        effective_from=timezone.now() - timedelta(seconds=1),
        merchant=biz.merchant,
    )
    again = biz.owner.get(f"/payments/{p['id']}").json()
    assert again["fee"] == original_fee
    p2 = paid(biz, "1000.00", phone="+254711000200")
    assert Decimal(p2["fee"]) > Decimal(original_fee)
    snap = Payment.objects.get(id=p["id"]).fee_snapshot
    assert snap and isinstance(snap, (list, dict))


def test_fees_never_exceed_amount_constraint(biz):
    p = paid(biz)
    with pytest.raises(IntegrityError), transaction.atomic():
        Payment.objects.filter(id=p["id"]).update(fee=Decimal("999999.00"))


def test_successful_requires_verification_constraint(biz):
    r = biz.mm_payment()
    with pytest.raises(IntegrityError), transaction.atomic():
        Payment.objects.filter(id=r.json()["id"]).update(status="SUCCESSFUL", verified=False)


def test_duplicate_provider_reference_constraint(biz):
    a = paid(biz, phone="+254711000300")
    b = paid(biz, phone="+254711000400")
    ref = Payment.objects.get(id=a["id"]).provider_reference
    with pytest.raises(IntegrityError), transaction.atomic():
        Payment.objects.filter(id=b["id"]).update(provider_reference=ref)


def test_partial_and_full_refund(biz):
    p = paid(biz, "1000.00")
    r = biz.owner.post(f"/payments/{p['id']}/refunds", {"amount": "400.00", "reason": "Returned item"}, key=uuid.uuid4().hex)
    assert r.status_code == 201 and r.json()["status"] == "PROCESSING"
    # Requested is not refunded: no money has moved yet.
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["refundedAmount"] == "0.00" and got["status"] == "SUCCESSFUL"
    Refund.objects.filter(payment_id=p["id"]).update(due_at=timezone.now() - timedelta(seconds=1))
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["status"] == "PARTIALLY_REFUNDED" and got["refundedAmount"] == "400.00"
    over = biz.owner.post(f"/payments/{p['id']}/refunds", {"amount": "600.01", "reason": "Too much"}, key=uuid.uuid4().hex)
    assert over.status_code == 422 and over.json()["error"]["code"] == "REFUND_EXCEEDS_AMOUNT"
    biz.owner.post(f"/payments/{p['id']}/refunds", {"amount": "600.00", "reason": "Rest"}, key=uuid.uuid4().hex)
    Refund.objects.filter(payment_id=p["id"]).update(due_at=timezone.now() - timedelta(seconds=1))
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["status"] == "REFUNDED" and got["refundedAmount"] == "1000.00"
    assert Journal.objects.filter(refund__payment_id=p["id"], kind="REFUND").count() == 2
    assert _balanced()


def test_refund_idempotency(biz):
    p = paid(biz)
    key = uuid.uuid4().hex
    a = biz.owner.post(f"/payments/{p['id']}/refunds", {"amount": "100.00", "reason": "Dup"}, key=key)
    b = biz.owner.post(f"/payments/{p['id']}/refunds", {"amount": "100.00", "reason": "Dup"}, key=key)
    assert a.json()["id"] == b.json()["id"]
    c = biz.owner.post(f"/payments/{p['id']}/refunds", {"amount": "200.00", "reason": "Dup"}, key=key)
    assert c.status_code == 409


def test_refund_of_unpaid_payment_refused(biz):
    r = biz.mm_payment().json()
    x = biz.owner.post(f"/payments/{r['id']}/refunds", {"amount": "1.00", "reason": "Not paid"}, key=uuid.uuid4().hex)
    assert x.status_code == 409 and x.json()["error"]["code"] == "REFUND_NOT_ALLOWED"


def test_live_refund_waits_for_provider_reference(biz):
    p = paid(biz)
    Payment.objects.filter(id=p["id"]).update(sandbox=False)
    r = biz.owner.post(f"/payments/{p['id']}/refunds", {"amount": "100.00", "reason": "Live"}, key=uuid.uuid4().hex)
    assert r.json()["status"] == "REQUESTED"
    from apps.payments.engine import complete_refund

    with pytest.raises(Exception):
        complete_refund(Refund.objects.get(id=r.json()["id"]), "")


def _verified_account(biz):
    r = biz.owner.post(
        "/settlement-accounts", {"kind": "BANK", "institution": "KCB", "accountName": "Mama Mboga Ltd", "accountNumber": "1234 5678 9012"}
    )
    assert r.status_code == 201, r.json()
    a = SettlementAccount.objects.get(id=r.json()["id"])
    assert "1234 5678 9012" not in r.content.decode() and r.json()["accountMasked"].endswith("9012")
    a.status = "VERIFIED"
    a.save()
    biz.owner.post(f"/settlement-accounts/{a.id}/primary")
    return a


def test_paid_is_not_settled_until_provider_reference(biz):
    _verified_account(biz)
    p = paid(biz, "1000.00")
    assert p["settlementStatus"] == "UNSETTLED"
    batches = stl.build_batches(biz.merchant, upto=timezone.now() + timedelta(seconds=1))
    assert len(batches) == 1
    s = batches[0]
    assert s.status == "PENDING" and s.reference.startswith("DEMO-STL") and s.net == Decimal(p["net"])
    got = biz.owner.get(f"/payments/{p['id']}").json()
    assert got["settlementStatus"] == "PENDING"
    with pytest.raises(Exception):
        stl.set_status(s, "SETTLED")  # no payout reference
    stl.set_status(s, "PROCESSING")
    assert biz.owner.get(f"/payments/{p['id']}").json()["settlementStatus"] == "PROCESSING"
    summary = biz.owner.get("/settlements/summary").json()
    assert summary["settled"] in ("0.00", "0") if "settled" in summary else True
    stl.set_status(s, "SETTLED", provider_reference="PAYOUT-123")
    assert biz.owner.get(f"/payments/{p['id']}").json()["settlementStatus"] == "SETTLED"
    assert Journal.objects.filter(settlement=s, kind="SETTLEMENT").count() == 1
    assert _balanced()
    # Merchant payable for this merchant is back to zero after payout.
    payable = ledger.account("MERCHANT_PAYABLE", "KES", merchant=biz.merchant, sandbox=True)
    assert ledger.balance(payable) == Decimal("0.00")


def test_no_verified_account_puts_batch_on_hold(biz):
    paid(biz)
    s = stl.build_batches(biz.merchant, upto=timezone.now() + timedelta(seconds=1))[0]
    assert s.status == "ON_HOLD"
    with pytest.raises(IntegrityError), transaction.atomic():
        Settlement.objects.filter(pk=s.pk).update(status="SETTLED", provider_reference=None)


def test_payment_not_settled_twice(biz):
    _verified_account(biz)
    paid(biz)
    first = stl.build_batches(biz.merchant, upto=timezone.now() + timedelta(seconds=1))
    second = stl.build_batches(biz.merchant, upto=timezone.now() + timedelta(seconds=1))
    assert len(first) == 1 and second == []


def test_cashier_never_sees_settlement_figures(biz):
    cashier, _ = biz.add("CASHIER")
    p = paid(biz, api=cashier)
    assert cashier.get("/settlements").status_code == 403
    assert cashier.get("/settlements/summary").status_code == 403
    assert cashier.get("/settlement-accounts").status_code == 403
    mine = cashier.get(f"/payments/{p['id']}").json()
    assert mine["status"] == "SUCCESSFUL"


def test_statement_import_matches_and_flags(biz):
    from apps.reconciliation.services import import_statement

    p = paid(biz, "1000.00")
    pay = Payment.objects.get(id=p["id"])
    now = timezone.now()
    import_statement(
        source="PROVIDER",
        name="M-Pesa statement",
        provider=pay.provider,
        merchant=biz.merchant,
        period_start=now - timedelta(days=1),
        period_end=now + timedelta(days=1),
        rows=[
            {"reference": pay.provider_reference, "amount": "999.00", "currency": "KES", "occurredAt": now},
            {"reference": "QWE123UNKNOWN", "amount": "50.00", "currency": "KES", "occurredAt": now},
        ],
    )
    exc = biz.owner.get("/reconciliation/exceptions").json()
    types = {e["type"] for e in exc}
    assert {"AMOUNT_MISMATCH", "UNMATCHED_PROVIDER"} <= types
    # The payment itself is never edited by reconciliation.
    assert Payment.objects.get(id=p["id"]).amount == Decimal("1000.00")


def test_reconciliation_actions_are_append_only(biz):
    from apps.reconciliation.models import ReconAuditEntry
    from apps.reconciliation.services import open_exception

    x = open_exception(biz.merchant, "MISSING_CONFIRMATION", "Test", key=f"t:{uuid.uuid4()}", currency="KES")
    for action, extra in (
        ("NOTE", {"note": "Called the provider"}),
        ("INVESTIGATE", {}),
        ("RESOLVE", {"code": "PROVIDER_CORRECTED", "note": "Confirmed"}),
        ("REOPEN", {"note": "New info"}),
    ):
        r = biz.owner.post(f"/reconciliation/exceptions/{x.id}/actions", {"action": action, **extra})
        assert r.status_code == 200, r.json()
    got = biz.owner.get(f"/reconciliation/exceptions/{x.id}").json()
    assert len(got["audit"]) >= 4 and got["status"] == "OPEN"
    e = ReconAuditEntry.objects.filter(exception=x).first()
    with pytest.raises((IntegrityError, InternalError)), transaction.atomic():
        ReconAuditEntry.objects.filter(pk=e.pk).update(note="rewritten")
    with pytest.raises((IntegrityError, InternalError)), transaction.atomic():
        ReconAuditEntry.objects.filter(pk=e.pk).delete()


def test_duplicate_payment_records_cannot_be_created_by_retries(biz):
    key = uuid.uuid4().hex
    for _ in range(3):
        biz.mm_payment(key=key)
    assert Payment.objects.filter(merchant=biz.merchant).count() == 1


def test_receipt_only_for_verified_success(biz):
    r = biz.mm_payment(phone="+254711000001").json()  # simulated cancellation
    Payment.objects.filter(id=r["id"]).update(created_at=timezone.now() - timedelta(seconds=30))
    got = biz.owner.get(f"/payments/{r['id']}").json()
    assert got["status"] == "FAILED" and got["receiptId"] is None
    assert biz.owner.get(f"/payments/{r['id']}/receipt").status_code in (404, 409)
    p = paid(biz)
    rc = biz.owner.get(f"/receipts/{p['receiptId']}").json()
    assert rc["paymentId"] == p["id"] and rc["number"].startswith("DEMO-RCT")
    pdf = biz.owner.get(f"/receipts/{p['receiptId']}/pdf")
    assert pdf.status_code == 200 and pdf["Content-Type"] == "application/pdf" and pdf.content.startswith(b"%PDF")
    assert b"DEMO" in pdf.content


def test_dashboard_counts_only_verified(biz):
    paid(biz, "1000.00")
    biz.mm_payment(amount="5000.00", phone="+254711000005")  # never answers
    d = biz.owner.get("/dashboard").json()
    assert d["today"]["grossSales"] == "1000.00" and d["today"]["successful"] == 1
    assert d["today"]["pending"] == 1 and d["today"]["pendingAmount"] == "5000.00"
