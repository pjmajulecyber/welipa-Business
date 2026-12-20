from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q, Sum

from common.money import ZERO

from .models import Entry, Journal, LedgerAccount


def account(code: str, currency: str, *, merchant=None, provider=None, sandbox=False) -> LedgerAccount:
    acc, _ = LedgerAccount.objects.get_or_create(
        code=code, currency=currency, merchant=merchant, provider=provider, sandbox=sandbox, defaults={"type": LedgerAccount.CODES[code]}
    )
    return acc


@transaction.atomic
def post(reference: str, kind: str, currency: str, lines: list[tuple[LedgerAccount, str, Decimal]], **links) -> Journal:
    """Post one balanced journal. Same reference twice returns the first journal (idempotent)."""
    existing = Journal.objects.filter(reference=reference).first()
    if existing:
        return existing
    lines = [(a, s, Decimal(v)) for a, s, v in lines if Decimal(v) != 0]
    debits = sum((v for _, s, v in lines if s == Entry.Side.DEBIT), ZERO)
    credits = sum((v for _, s, v in lines if s == Entry.Side.CREDIT), ZERO)
    if debits != credits or debits <= 0:
        raise ValueError(f"Unbalanced journal {reference}: debits {debits} credits {credits}")
    if any(a.currency != currency for a, _, _ in lines):
        raise ValueError("All entries of a journal use its currency")
    try:
        with transaction.atomic():
            j = Journal.objects.create(reference=reference, kind=kind, currency=currency, **links)
            Entry.objects.bulk_create([Entry(journal=j, account=a, side=s, amount=v) for a, s, v in lines])
    except IntegrityError:
        return Journal.objects.get(reference=reference)
    return j


def _accts(p):
    m, cur, sb = p.merchant, p.currency, p.sandbox
    return (
        account("PROVIDER_CLEARING", cur, provider=p.provider, sandbox=sb),
        account("MERCHANT_PAYABLE", cur, merchant=m, sandbox=sb),
        account("PROVIDER_FEES", cur, provider=p.provider, sandbox=sb),
        account("WELIPA_FEE_REVENUE", cur, sandbox=sb),
    )


def post_capture(p) -> Journal:
    clearing, payable, pfees, revenue = _accts(p)
    D, C = Entry.Side.DEBIT, Entry.Side.CREDIT
    return post(
        f"capture:{p.id}",
        Journal.Kind.PAYMENT_CAPTURE,
        p.currency,
        [(clearing, D, p.amount), (payable, C, p.net), (pfees, C, p.provider_fee), (revenue, C, p.welipa_fee)],
        merchant=p.merchant,
        payment=p,
        sandbox=p.sandbox,
        memo=f"Verified payment {p.reference}",
    )


def post_refund(r) -> Journal:
    p = r.payment
    clearing, payable, _, _ = _accts(p)
    return post(
        f"refund:{r.id}",
        Journal.Kind.REFUND,
        p.currency,
        [(payable, Entry.Side.DEBIT, r.amount), (clearing, Entry.Side.CREDIT, r.amount)],
        merchant=p.merchant,
        payment=p,
        refund=r,
        sandbox=p.sandbox,
        memo=f"Refund on {p.reference}",
    )


def post_settlement(s, payments) -> Journal:
    """Provider paid the merchant: clear what we tracked as payable and the provider's fees."""
    D, C = Entry.Side.DEBIT, Entry.Side.CREDIT
    lines = []
    by_provider: dict = {}
    for p in payments:
        by_provider.setdefault((p.provider_id, p.sandbox), []).append(p)
    for (_, sb), ps in by_provider.items():
        prov = ps[0].provider
        clearing = account("PROVIDER_CLEARING", s.currency, provider=prov, sandbox=sb)
        pfees = account("PROVIDER_FEES", s.currency, provider=prov, sandbox=sb)
        payable = account("MERCHANT_PAYABLE", s.currency, merchant=s.merchant, sandbox=sb)
        net = sum((p.net - p.refunded_amount for p in ps), ZERO)
        fees = sum((p.provider_fee for p in ps), ZERO)
        lines += [(payable, D, net), (pfees, D, fees), (clearing, C, net + fees)]
    return post(
        f"settlement:{s.id}",
        Journal.Kind.SETTLEMENT,
        s.currency,
        lines,
        merchant=s.merchant,
        settlement=s,
        memo=f"Settlement {s.reference}",
    )


def reverse(j: Journal, reason: str, user=None) -> Journal:
    """A correcting journal that mirrors the original. The original stays as it was."""
    D, C = Entry.Side.DEBIT, Entry.Side.CREDIT
    lines = [(e.account, C if e.side == D else D, e.amount) for e in j.entries.all()]
    return post(
        f"reversal:{j.id}",
        Journal.Kind.REVERSAL,
        j.currency,
        lines,
        merchant=j.merchant,
        payment=j.payment,
        reverses=j,
        sandbox=j.sandbox,
        memo=reason[:300],
        created_by=user,
    )


def balance(acc: LedgerAccount) -> Decimal:
    agg = Entry.objects.filter(account=acc).aggregate(d=Sum("amount", filter=Q(side="DEBIT")), c=Sum("amount", filter=Q(side="CREDIT")))
    d, c = agg["d"] or ZERO, agg["c"] or ZERO
    return d - c if acc.type in (LedgerAccount.Type.ASSET, LedgerAccount.Type.EXPENSE) else c - d


def trial_balance(currency: str, sandbox: bool = False) -> dict:
    agg = Entry.objects.filter(account__currency=currency, account__sandbox=sandbox).aggregate(
        d=Sum("amount", filter=Q(side="DEBIT")), c=Sum("amount", filter=Q(side="CREDIT"))
    )
    return {"debits": agg["d"] or ZERO, "credits": agg["c"] or ZERO}
