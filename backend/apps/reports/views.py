import csv
import io
from datetime import date

from django.http import HttpResponse
from rest_framework.response import Response

from apps.payments.views import visible_payments
from common.api import Api, ctx, merchant_of, need
from common.exceptions import Forbidden, Validation
from common.money import fmt
from common.timeutil import day_bounds, iso

from . import services


def _scope(c, branch_id):
    qs = visible_payments(c)
    if branch_id:
        if not c.employee.branch_allowed(branch_id):
            raise Forbidden()
        qs = qs.filter(branch_id=branch_id)
    return qs


def _uuid_or_none(v):
    import uuid

    try:
        return str(uuid.UUID(v)) if v else None
    except ValueError:
        raise Validation("Invalid branchId")


class DashboardView(Api):
    def get(self, request):
        c = ctx(request)
        merchant_of(c)
        bid = _uuid_or_none(request.query_params.get("branchId"))
        if bid and not c.employee.branch_allowed(bid):
            bid = None
        return Response(services.dashboard(c, _scope(c, bid), bid))


def _range(request):
    try:
        frm, to = date.fromisoformat(request.query_params.get("from", "")), date.fromisoformat(request.query_params.get("to", ""))
    except ValueError:
        raise Validation("from and to use YYYY-MM-DD")
    if frm > to or (to - frm).days > 366:
        raise Validation("Choose a range of at most a year")
    return frm, to


class SalesReportView(Api):
    def get(self, request):
        c = need(request, "VIEW_REPORTS")
        merchant_of(c)
        frm, to = _range(request)
        bid = _uuid_or_none(request.query_params.get("branchId"))
        return Response(services.sales_report(c, _scope(c, bid), frm, to))


class TransactionsExportView(Api):
    """CSV of transactions in the range (no card data, phones masked). Demo rows are marked."""

    def get(self, request):
        c = need(request, "VIEW_REPORTS")
        m = merchant_of(c)
        frm, to = _range(request)
        bid = _uuid_or_none(request.query_params.get("branchId"))
        qs = (
            _scope(c, bid)
            .filter(created_at__gte=day_bounds(frm, m.time_zone)[0], created_at__lt=day_bounds(to, m.time_zone)[1])
            .select_related("provider", "branch")
            .order_by("created_at")
        )
        from apps.payments.presenters import wire_status

        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(
            [
                "reference",
                "created_at",
                "branch",
                "method",
                "provider",
                "status",
                "verified",
                "amount",
                "fee",
                "net",
                "refunded",
                "currency",
                "provider_reference",
                "customer_phone",
                "settlement_status",
                "demo",
            ]
        )
        for p in qs.iterator():
            w.writerow(
                [
                    p.reference,
                    iso(p.created_at),
                    p.branch.name,
                    p.method,
                    p.provider.label if p.provider_id else "",
                    wire_status(p),
                    p.verified,
                    fmt(p.amount),
                    fmt(p.fee) if p.verified else "",
                    fmt(p.net) if p.verified else "",
                    fmt(p.refunded_amount),
                    p.currency,
                    p.provider_reference or p.acquirer_reference or "",
                    p.customer_phone_masked or "",
                    p.settlement_status,
                    "DEMO" if p.sandbox else "",
                ]
            )
        resp = HttpResponse(buf.getvalue(), content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = f'attachment; filename="transactions-{frm}-{to}.csv"'
        return resp
