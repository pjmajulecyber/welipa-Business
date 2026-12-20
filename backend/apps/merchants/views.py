from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.audit import services as audit
from common.api import Api, ctx, merchant_of, need, validate
from common.exceptions import Conflict, Forbidden, NotFound, Validation

from . import presenters, services
from .models import Branch, KybDocument, KybRequest, Merchant


class CreateMerchantIn(serializers.Serializer):
    legalName = serializers.CharField(min_length=2, max_length=160)
    tradingName = serializers.CharField(min_length=2, max_length=160)
    category = serializers.ChoiceField(Merchant.Category.values)
    country = serializers.CharField(min_length=2, max_length=2)
    city = serializers.CharField(min_length=2, max_length=80)
    address = serializers.CharField(min_length=2, max_length=200)
    ownerFirstName = serializers.CharField(min_length=1, max_length=80)
    ownerLastName = serializers.CharField(min_length=1, max_length=80)


class UpdateMerchantIn(serializers.Serializer):
    tradingName = serializers.CharField(min_length=2, max_length=160, required=False)
    registrationNumber = serializers.CharField(max_length=60, required=False, allow_blank=True)
    taxId = serializers.CharField(max_length=40, required=False, allow_blank=True)
    address = serializers.CharField(max_length=200, required=False)
    city = serializers.CharField(max_length=80, required=False)
    contactEmail = serializers.EmailField(required=False, allow_null=True)


UPDATE_FIELDS = {
    "tradingName": "trading_name",
    "registrationNumber": "registration_number",
    "taxId": "tax_id",
    "address": "address",
    "city": "city",
    "contactEmail": "contact_email",
}


class MerchantView(Api):
    def get(self, request):
        m = merchant_of(ctx(request))
        services.dev_auto_approve(m)
        return Response(presenters.merchant(m))

    def post(self, request):
        c = ctx(request)
        if c.merchant is not None:
            raise Conflict("Business already set up")
        if c.employee.role != "OWNER":
            raise Forbidden()
        body = validate(CreateMerchantIn, request.data)
        m = services.create_merchant(c.employee, body, request)
        return Response(presenters.merchant(m), status=201)

    def patch(self, request):
        c = need(request, "MANAGE_BUSINESS")
        m = merchant_of(c)
        body = validate(UpdateMerchantIn, request.data)
        # Legal identity is fixed once verification started: changes go through WELIPA support.
        if m.status not in (Merchant.Status.REGISTERED, Merchant.Status.PENDING_VERIFICATION, Merchant.Status.REJECTED):
            if any(k in body for k in ("registrationNumber", "taxId")):
                raise Conflict("Registration and tax numbers can only be changed by Welipa support after verification.")
        for k, v in body.items():
            setattr(m, UPDATE_FIELDS[k], v if v != "" else None)
        m.save()
        audit.by_staff(c, request, "merchant.updated", obj=m, data={"fields": sorted(body)})
        return Response(presenters.merchant(m))


class KybView(Api):
    def get(self, request):
        m = merchant_of(ctx(request))
        services.dev_auto_approve(m)
        return Response(presenters.kyb(m))


class KybUploadIn(serializers.Serializer):
    type = serializers.ChoiceField(KybDocument.Type.values)
    uri = serializers.CharField(max_length=500, required=False, allow_blank=True)
    fileName = serializers.CharField(max_length=200, required=False, allow_null=True)


MAX_UPLOAD = 10 * 1024 * 1024
ALLOWED_TYPES = {"application/pdf", "image/jpeg", "image/png", "image/heic"}


class KybDocumentsView(Api):
    """Accepts multipart (field `file`) or, from the current app, JSON with a reference URI."""

    parser_classes = [JSONParser, MultiPartParser, FormParser]

    @transaction.atomic
    def post(self, request):
        c = need(request, "MANAGE_BUSINESS")
        m = merchant_of(c)
        if m.status in (Merchant.Status.UNDER_REVIEW, Merchant.Status.CLOSED):
            raise Conflict("Documents can't be changed while your business is being reviewed.")
        body = validate(KybUploadIn, request.data)
        f = request.FILES.get("file")
        if f is None and not body.get("uri"):
            raise Validation("Attach the document.", {"fields": {"file": ["Required."]}})
        if f is not None and (f.size > MAX_UPLOAD or (f.content_type or "") not in ALLOWED_TYPES):
            raise Validation("Upload a PDF, JPG or PNG under 10 MB.")
        doc, _ = KybDocument.objects.get_or_create(merchant=m, type=body["type"])
        if doc.status == KybDocument.Status.ACCEPTED and m.is_approved:
            raise Conflict("This document was already accepted.")
        if f is not None:
            doc.file = f
        doc.source_uri = body.get("uri") or ""
        doc.file_name = body.get("fileName") or (f.name if f else None)
        doc.status = KybDocument.Status.SUBMITTED
        doc.note = None
        doc.submitted_at = timezone.now()
        doc.save()
        if m.status in (Merchant.Status.REGISTERED, Merchant.Status.REJECTED):
            services.transition(m, Merchant.Status.PENDING_VERIFICATION, actor=c.user, request=request)
        audit.by_staff(c, request, "kyb.document_uploaded", obj=doc, data={"type": doc.type})
        return Response(presenters.kyb(m))


class KybSubmitView(Api):
    @transaction.atomic
    def post(self, request):
        c = need(request, "MANAGE_BUSINESS")
        m = merchant_of(c)
        from apps.markets.services import required_documents

        docs = {d.type: d.status for d in m.kyb_documents.all()}
        missing = [
            t
            for t in required_documents(m.country, m.category)
            if docs.get(t) not in (KybDocument.Status.SUBMITTED, KybDocument.Status.ACCEPTED)
        ]
        if missing:
            raise Validation("Upload every document first", {"missing": missing})
        if m.status == Merchant.Status.UNDER_REVIEW:
            return Response(presenters.kyb(m))
        services.transition(m, Merchant.Status.UNDER_REVIEW, actor=c.user, request=request)
        return Response(presenters.kyb(m))


class KybAnswerIn(serializers.Serializer):
    answer = serializers.CharField(min_length=1, max_length=2000)


class KybRequestAnswerView(Api):
    def post(self, request, rid):
        c = need(request, "MANAGE_BUSINESS")
        m = merchant_of(c)
        r = KybRequest.objects.filter(id=rid, merchant=m).first()
        if r is None:
            raise NotFound()
        body = validate(KybAnswerIn, request.data)
        r.answer = body["answer"]
        r.answered_at = timezone.now()
        r.save()
        audit.by_staff(c, request, "kyb.request_answered", obj=r)
        return Response(presenters.kyb(m))


# ---------- Branches ----------


class BranchIn(serializers.Serializer):
    name = serializers.CharField(min_length=2, max_length=120)
    address = serializers.CharField(min_length=2, max_length=200)
    city = serializers.CharField(min_length=2, max_length=80)
    phone = serializers.CharField(max_length=16, allow_null=True, required=False)
    managerId = serializers.UUIDField(allow_null=True, required=False)
    enabledMethods = serializers.ListField(child=serializers.ChoiceField(Branch.METHODS))
    status = serializers.ChoiceField(["ACTIVE", "INACTIVE"])


def visible_branches(c):
    qs = Branch.objects.filter(merchant=c.merchant)
    if not c.employee.business_wide:
        qs = qs.filter(id__in=c.employee.branches.values("id"))
    return qs.order_by("created_at")


def _manager(c, manager_id):
    if not manager_id:
        return None
    from apps.team.models import Employee

    e = Employee.objects.filter(id=manager_id, merchant=c.merchant).exclude(status="REMOVED").first()
    if e is None:
        raise Validation("Choose a manager from your team.", {"fields": {"managerId": ["Not on your team."]}})
    return e


class BranchesView(Api):
    def get(self, request):
        c = ctx(request)
        merchant_of(c)
        return Response([presenters.branch(b) for b in visible_branches(c)])

    @transaction.atomic
    def post(self, request):
        c = need(request, "MANAGE_BRANCHES")
        m = merchant_of(c)
        body = validate(BranchIn, request.data)
        manager = _manager(c, body.get("managerId"))
        b = services.create_branch(m, body, manager)
        if manager and not manager.business_wide:
            manager.branches.add(b)
        audit.by_staff(c, request, "branch.created", obj=b, activity="BRANCH_UPDATED", detail=f"Created {b.name}", branch=b)
        return Response(presenters.branch(b), status=201)


class BranchView(Api):
    def get(self, request, bid):
        c = ctx(request)
        b = visible_branches(c).filter(id=bid).first()
        if b is None:
            raise NotFound()
        return Response(presenters.branch(b))

    @transaction.atomic
    def put(self, request, bid):
        c = need(request, "MANAGE_BRANCHES")
        b = visible_branches(c).filter(id=bid).first()
        if b is None:
            raise NotFound()
        body = validate(BranchIn, request.data)
        if b.status == Branch.Status.SUSPENDED and body["status"] == "ACTIVE":
            raise Conflict("This branch was suspended by Welipa. Contact support.")
        manager = _manager(c, body.get("managerId"))
        b.name, b.address, b.city = body["name"], body["address"], body["city"]
        b.phone = body.get("phone")
        b.manager = manager
        b.enabled_methods = services._methods(body["enabledMethods"])
        if b.status != Branch.Status.SUSPENDED:
            b.status = body["status"]
        b.save()
        if manager and not manager.business_wide:
            manager.branches.add(b)
        audit.by_staff(c, request, "branch.updated", obj=b, activity="BRANCH_UPDATED", detail=f"Updated {b.name}", branch=b)
        return Response(presenters.branch(b))
