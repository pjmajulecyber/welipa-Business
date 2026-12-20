from rest_framework import serializers
from rest_framework.response import Response

from apps.audit import services as audit
from common.api import Api, merchant_of, need, validate
from common.exceptions import Conflict, NotFound
from common.money import fmt
from common.timeutil import iso

from .models import Dispute, DisputeEvidence


def present(d: Dispute, internal=False) -> dict:
    return {
        "id": str(d.id),
        "reference": d.reference,
        "paymentId": str(d.payment_id),
        "paymentReference": d.payment.reference,
        "amount": fmt(d.amount),
        "currency": d.currency,
        "reason": d.reason,
        "source": d.source,
        "status": d.status,
        "evidenceDueAt": iso(d.evidence_due_at),
        "resolution": d.resolution,
        "createdAt": iso(d.created_at),
        "resolvedAt": iso(d.resolved_at),
        "evidence": [
            {"id": str(e.id), "kind": e.kind, "description": e.description, "at": iso(e.at)} for e in d.evidence.all().order_by("at")
        ],
        "notes": [
            {"author": n.author, "note": n.note, "at": iso(n.at)} for n in d.notes.all().order_by("at") if internal or not n.internal
        ],
    }


def visible(c):
    from apps.payments.views import visible_payments

    return Dispute.objects.filter(merchant=c.merchant, payment__in=visible_payments(c)).select_related("payment")


class DisputesView(Api):
    def get(self, request):
        c = need(request, "ISSUE_REFUNDS", "RECONCILE", "VIEW_ALL_TRANSACTIONS")
        merchant_of(c)
        return Response([present(d) for d in visible(c).order_by("-created_at")[:200]])


class DisputeView(Api):
    def get(self, request, did):
        c = need(request, "ISSUE_REFUNDS", "RECONCILE", "VIEW_ALL_TRANSACTIONS")
        d = visible(c).filter(id=did).first()
        if d is None:
            raise NotFound()
        return Response(present(d))


class EvidenceIn(serializers.Serializer):
    kind = serializers.ChoiceField(["RECEIPT", "DELIVERY_PROOF", "COMMUNICATION", "OTHER"])
    description = serializers.CharField(min_length=3, max_length=500)


class DisputeEvidenceView(Api):
    from rest_framework.parsers import JSONParser, MultiPartParser

    parser_classes = [JSONParser, MultiPartParser]

    def post(self, request, did):
        c = need(request, "ISSUE_REFUNDS", "RECONCILE")
        d = visible(c).filter(id=did).first()
        if d is None:
            raise NotFound()
        if d.status in (Dispute.Status.WON, Dispute.Status.LOST, Dispute.Status.CLOSED):
            raise Conflict("This dispute is closed.")
        body = validate(EvidenceIn, request.data)
        DisputeEvidence.objects.create(
            dispute=d, kind=body["kind"], description=body["description"], file=request.FILES.get("file"), submitted_by_employee=c.employee
        )
        if d.status == Dispute.Status.EVIDENCE_REQUIRED:
            d.status = Dispute.Status.UNDER_REVIEW
            d.save(update_fields=["status"])
        audit.by_staff(c, request, "dispute.evidence", obj=d)
        return Response(present(d), status=201)
