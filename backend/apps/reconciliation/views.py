from datetime import timedelta

from rest_framework import serializers
from rest_framework.response import Response

from apps.audit import services as audit
from common.api import Api, merchant_of, need, validate
from common.exceptions import NotFound
from common.timeutil import iso, today

from . import services
from .models import ReconException, ReconRun, StatementImport


class SummaryView(Api):
    def get(self, request):
        from apps.payments.models import Payment
        from apps.settlements.models import Settlement

        c = need(request, "RECONCILE")
        m = merchant_of(c)
        t = today(m.time_zone)
        frm = t - timedelta(days=29)
        from common.timeutil import day_bounds

        start = day_bounds(frm, m.time_zone)[0]
        scope = Payment.objects.filter(merchant=m, created_at__gte=start)
        ex = ReconException.objects.filter(merchant=m)
        open_payments = set(ex.exclude(status="RESOLVED").exclude(payment__isnull=True).values_list("payment_id", flat=True))
        last = ReconRun.objects.filter(finished_at__isnull=False).order_by("-finished_at").first()
        types = {}
        for x in ex.exclude(status="RESOLVED").values_list("type", flat=True):
            types[x] = types.get(x, 0) + 1

        def src(source, name, qs, provider=None):
            imp = StatementImport.objects.filter(source=source, merchant__in=[m, None])
            if provider:
                imp = imp.filter(provider_id=provider)
            li = imp.order_by("-imported_at").first()
            return {
                "source": source,
                "name": name,
                "records": qs.count(),
                "lastImportAt": iso(li.imported_at) if li else iso(last.finished_at if last else m.created_at),
            }

        return Response(
            {
                "from": frm.isoformat(),
                "to": t.isoformat(),
                "lastRunAt": iso(last.finished_at) if last else iso(m.created_at),
                "totalRecords": scope.count(),
                "matched": scope.exclude(id__in=open_payments).count(),
                "exceptions": ex.count(),
                "open": ex.filter(status="OPEN").count(),
                "investigating": ex.filter(status="INVESTIGATING").count(),
                "resolved": ex.filter(status="RESOLVED").count(),
                "byType": [{"type": k, "count": v} for k, v in sorted(types.items())],
                "sources": [
                    src("PROVIDER", "Welipa ledger", scope) | {"source": "WELIPA"},
                    src("PROVIDER", "M-Pesa statement", scope.filter(provider_id="mpesa-ke"), "mpesa-ke"),
                    src("ACQUIRER", "Card acquirer report", scope.filter(method="CARD_SOFTPOS")),
                    src("SETTLEMENT", "Settlement reports", Settlement.objects.filter(merchant=m, status="SETTLED")),
                ],
            }
        )


class ExceptionsView(Api):
    def get(self, request):
        c = need(request, "RECONCILE")
        merchant_of(c)
        qs = ReconException.objects.filter(merchant=c.merchant).prefetch_related("audit")
        q = request.query_params
        if st := q.get("status"):
            qs = qs.filter(status=st)
        if ty := q.get("type"):
            qs = qs.filter(type=ty)
        items = list(qs.order_by("-detected_at")[:300])
        if needle := q.get("q", "").strip().lower():
            items = [
                x
                for x in items
                if needle in x.summary.lower()
                or needle in str((x.welipa_record or {}).get("reference", "")).lower()
                or needle in str((x.external_record or {}).get("reference", "")).lower()
            ]
        return Response([services.present(x) for x in items])


class ExceptionView(Api):
    def get(self, request, xid):
        c = need(request, "RECONCILE")
        x = ReconException.objects.filter(merchant=c.merchant, id=xid).first()
        if x is None:
            raise NotFound()
        return Response(services.present(x))


class ActionIn(serializers.Serializer):
    action = serializers.ChoiceField(["NOTE", "INVESTIGATE", "RESOLVE", "REOPEN"])
    note = serializers.CharField(max_length=500, allow_null=True, required=False)
    code = serializers.ChoiceField(
        ["PROVIDER_CORRECTED", "REFUND_ISSUED", "DUPLICATE_CONFIRMED", "TIMING_DIFFERENCE", "ESCALATED_TO_PROVIDER", "OTHER"],
        required=False,
    )

    def validate(self, d):
        a, note = d["action"], (d.get("note") or "")
        if a == "NOTE" and len(note) < 3 or a == "REOPEN" and len(note) < 3:
            raise serializers.ValidationError("A note of at least 3 characters is required")
        if a == "RESOLVE" and (len(note) < 5 or not d.get("code")):
            raise serializers.ValidationError("A resolution code and a note of at least 5 characters are required")
        return d


class ExceptionActionView(Api):
    def post(self, request, xid):
        c = need(request, "RECONCILE")
        x = ReconException.objects.filter(merchant=c.merchant, id=xid).first()
        if x is None:
            raise NotFound()
        body = validate(ActionIn, request.data)
        x = services.act(
            x, body["action"], actor_name=c.employee.full_name or c.user.phone, actor=c.user, note=body.get("note"), code=body.get("code")
        )
        audit.by_staff(c, request, "recon.action", obj=x, activity="RECON_NOTE", detail=f"{body['action']} · {x.type}", branch=x.branch)
        return Response(services.present(x))
