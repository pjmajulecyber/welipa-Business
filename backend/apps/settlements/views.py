from django.db import transaction
from rest_framework import serializers
from rest_framework.response import Response

from apps.audit import services as audit
from common.api import Api, merchant_of, need, validate
from common.exceptions import Conflict, NotFound, Validation

from . import services
from .models import Settlement, SettlementAccount


class SummaryView(Api):
    def get(self, request):
        c = need(request, "VIEW_SETTLEMENTS")
        return Response(services.summary(merchant_of(c)))


class SettlementsView(Api):
    def get(self, request):
        c = need(request, "VIEW_SETTLEMENTS")
        merchant_of(c)
        try:
            start = max(0, int(request.query_params.get("cursor") or 0))
        except ValueError:
            raise Validation("Invalid cursor")
        qs = Settlement.objects.filter(merchant=c.merchant).order_by("-period_end", "-created_at")
        page = list(qs[start : start + 21])
        return Response({"items": [services.present(s) for s in page[:20]], "nextCursor": str(start + 20) if len(page) > 20 else None})


class SettlementView(Api):
    def get(self, request, sid):
        c = need(request, "VIEW_SETTLEMENTS")
        s = Settlement.objects.filter(merchant=c.merchant, id=sid).first()
        if s is None:
            raise NotFound()
        return Response(services.present(s))


class AccountIn(serializers.Serializer):
    kind = serializers.ChoiceField(["BANK", "MOBILE_MONEY"])
    institution = serializers.CharField(min_length=2, max_length=80)
    accountName = serializers.CharField(min_length=2, max_length=120)
    accountNumber = serializers.RegexField(r"^[0-9+ ]{6,20}$")


class AccountsView(Api):
    def get(self, request):
        c = need(request, "VIEW_SETTLEMENTS", "MANAGE_SETTLEMENT_ACCOUNTS")
        merchant_of(c)
        return Response([services.present_account(a) for a in SettlementAccount.objects.filter(merchant=c.merchant).order_by("created_at")])

    def post(self, request):
        c = need(request, "MANAGE_SETTLEMENT_ACCOUNTS")
        merchant_of(c)
        body = validate(AccountIn, request.data)
        return Response(services.present_account(services.add_account(c, body, request)), status=201)


class AccountPrimaryView(Api):
    @transaction.atomic
    def post(self, request, aid):
        c = need(request, "MANAGE_SETTLEMENT_ACCOUNTS")
        a = SettlementAccount.objects.select_for_update().filter(merchant=c.merchant, id=aid).first()
        if a is None:
            raise NotFound()
        if a.status != SettlementAccount.Status.VERIFIED:
            raise Conflict("Only verified accounts can receive settlements.")
        SettlementAccount.objects.filter(merchant=c.merchant, primary=True).exclude(pk=a.pk).update(primary=False)
        a.primary = True
        a.save(update_fields=["primary"])
        audit.by_staff(
            c,
            request,
            "settlement_account.primary",
            obj=a,
            activity="SETTLEMENT_ACCOUNT_CHANGED",
            detail=f"Primary set to {a.institution} {a.account_masked}",
        )
        return Response(services.present_account(a))
