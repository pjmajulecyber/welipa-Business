"""Dashboard and sales reports, in the merchant's time zone. Sales = verified SUCCESSFUL payments only."""

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db.models import Sum
from django.utils import timezone

from apps.payments.models import Payment, Refund
from common.money import ZERO, fmt
from common.timeutil import day_bounds, iso, today

S = Payment.Status
PENDING_WIRE = [S.CREATED, S.PENDING, S.AWAITING_AUTHORIZATION, S.PROCESSING, S.UNKNOWN, S.RECONCILING]


def sales_qs(qs):
    # Paid means verified. Reversed payments are not sales.
    return qs.filter(status=S.SUCCESSFUL, verified=True)


def _day(dt, tz) -> date:
    return dt.astimezone(ZoneInfo(tz)).date()


def _group(items, key, label):
    g = defaultdict(lambda: [ZERO, 0])
    for p in items:
        k = key(p)
        g[k][0] += p.amount
        g[k][1] += 1
    out = [{"key": k, "label": label(k), "gross": fmt(v[0]), "count": v[1]} for k, v in g.items()]
    return sorted(out, key=lambda x: Decimal(x["gross"]), reverse=True)


def dashboard(c, scope, branch_id) -> dict:
    m = c.merchant
    tz = m.time_zone
    t = today(tz)
    start, end = day_bounds(t, tz)
    todays = list(scope.filter(created_at__gte=start, created_at__lt=end))
    sales = [p for p in todays if p.status == S.SUCCESSFUL and p.verified]
    pending = [p for p in todays if p.status in PENDING_WIRE]
    failed = [p for p in todays if p.status in Payment.FINAL_FAILED]
    refunds = Refund.objects.filter(payment__in=scope, status=Refund.Status.COMPLETED, completed_at__gte=start, completed_at__lt=end)
    week_start = day_bounds(t - timedelta(days=6), tz)[0]
    month_start = day_bounds(t - timedelta(days=29), tz)[0]
    week = list(sales_qs(scope).filter(created_at__gte=week_start))
    month = sales_qs(scope).filter(created_at__gte=month_start).aggregate(s=Sum("amount"))
    month_count = sales_qs(scope).filter(created_at__gte=month_start).count()
    daily = []
    for i in range(6, -1, -1):
        d = t - timedelta(days=i)
        ps = [p for p in week if _day(p.created_at, tz) == d]
        daily.append({"date": d.isoformat(), "gross": fmt(sum((p.amount for p in ps), ZERO)), "count": len(ps)})
    awaiting = ZERO
    last = None
    if c.can("VIEW_SETTLEMENTS"):  # settlement figures only for roles allowed to see them
        agg = (
            sales_qs(scope)
            .filter(settlement_status__in=[Payment.Settlement.UNSETTLED, Payment.Settlement.PENDING, Payment.Settlement.PROCESSING])
            .aggregate(n=Sum("net"), r=Sum("refunded_amount"))
        )
        awaiting = (agg["n"] or ZERO) - (agg["r"] or ZERO)
        from apps.settlements.models import Settlement

        s = Settlement.objects.filter(merchant=m, status=Settlement.Status.SETTLED).order_by("-settled_at").first()
        if s:
            last = {
                "amount": fmt(s.net),
                "settledAt": iso(s.settled_at),
                "destination": f"{s.destination_institution} {s.destination_masked}",
            }
    return {
        "currency": m.currency,
        "branchId": branch_id,
        "asOf": iso(timezone.now()),
        "today": {
            "grossSales": fmt(sum((p.amount for p in sales), ZERO)),
            "transactions": len(todays),
            "successful": len(sales),
            "pending": len(pending),
            "pendingAmount": fmt(sum((p.amount for p in pending), ZERO)),
            "failed": len(failed),
            "failedAmount": fmt(sum((p.amount for p in failed), ZERO)),
            "refunds": fmt(refunds.aggregate(s=Sum("amount"))["s"] or ZERO),
            "refundCount": refunds.count(),
        },
        "awaitingSettlement": fmt(awaiting),
        "lastSettlement": last,
        "week": {"gross": fmt(sum((p.amount for p in week), ZERO)), "count": len(week)},
        "month": {"gross": fmt(month["s"] or ZERO), "count": month_count},
        "daily": daily,
        "byMethod": _group(sales, lambda p: p.method, lambda k: k),
    }


def sales_report(c, scope, frm: date, to: date) -> dict:
    from apps.merchants.models import Branch
    from apps.team.models import Employee

    m = c.merchant
    tz = m.time_zone
    start, end = day_bounds(frm, tz)[0], day_bounds(to, tz)[1]
    items = list(sales_qs(scope).filter(created_at__gte=start, created_at__lt=end).select_related("provider"))
    days = (to - frm).days + 1
    prev_from = frm - timedelta(days=days)
    earliest = scope.order_by("created_at").values_list("created_at", flat=True).first()
    covered = earliest is not None and _day(earliest, tz) <= prev_from
    prev = list(sales_qs(scope).filter(created_at__gte=day_bounds(prev_from, tz)[0], created_at__lt=start)) if covered else []
    gross = sum((p.amount for p in items), ZERO)
    fees = sum((p.fee for p in items), ZERO)
    refunds = sum((p.refunded_amount for p in items), ZERO)
    branches = {str(b.id): b.name for b in Branch.objects.filter(merchant=m)}
    staff = {str(e.id): e.full_name for e in Employee.objects.filter(merchant=m).select_related("user")}
    series = []
    for i in range(days):
        d = frm + timedelta(days=i)
        ps = [p for p in items if _day(p.created_at, tz) == d]
        series.append({"date": d.isoformat(), "gross": fmt(sum((p.amount for p in ps), ZERO)), "count": len(ps)})
    settlements = []
    if c.can("VIEW_SETTLEMENTS"):
        from apps.settlements.models import Settlement

        st = Settlement.objects.filter(merchant=m, status=Settlement.Status.SETTLED, settled_at__gte=start, settled_at__lt=end)
        per = defaultdict(lambda: ZERO)
        for s in st:
            per[_day(s.settled_at, tz)] += s.net
        settlements = [{"date": (frm + timedelta(days=i)).isoformat(), "net": fmt(per[frm + timedelta(days=i)])} for i in range(days)]
    return {
        "currency": m.currency,
        "from": frm.isoformat(),
        "to": to.isoformat(),
        "totals": {
            "gross": fmt(gross),
            "fees": fmt(fees),
            "refunds": fmt(refunds),
            "net": fmt(gross - fees - refunds),
            "count": len(items),
            "average": fmt(gross / len(items)) if items else "0.00",
        },
        "previous": {"gross": fmt(sum((p.amount for p in prev), ZERO)), "count": len(prev)},
        "series": series,
        "byBranch": _group(items, lambda p: str(p.branch_id), lambda k: branches.get(k, k)),
        "byCashier": _group(items, lambda p: str(p.cashier_id), lambda k: staff.get(k, k)),
        "byMethod": _group(items, lambda p: p.method, lambda k: k),
        "byProvider": _group(
            items, lambda p: p.provider_id or "other", lambda k: next((p.provider.label for p in items if p.provider_id == k), k)
        ),
        "refunds": {"count": sum(1 for p in items if p.refunded_amount > 0), "amount": fmt(refunds)},
        "settlements": settlements,
    }
