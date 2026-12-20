"""
Shared request plumbing: who is calling (session → employee → merchant), permission checks,
input validation with the API's error envelope, and Idempotency-Key handling.

Every merchant endpoint resolves the caller's merchant from the session, never from the URL or
body, so one merchant can never address another merchant's records.
"""

from dataclasses import dataclass

from rest_framework import serializers
from rest_framework.views import APIView

from .exceptions import ApiError, Forbidden, NotFound, Validation


@dataclass
class Ctx:
    user: object
    session: object
    employee: object
    merchant: object | None
    device: object | None

    @property
    def permissions(self) -> list[str]:
        return self.employee.permissions

    def can(self, perm: str) -> bool:
        return perm in self.employee.permissions


def ctx(request) -> Ctx:
    cached = getattr(request, "_welipa_ctx", None)
    if cached is not None:
        return cached
    from apps.team.models import Employee

    session = request.auth
    if session is None or getattr(session, "is_admin", False):
        raise ApiError("UNAUTHORIZED", status=401)
    employee = (
        Employee.objects.select_related("merchant", "custom_role", "user", "merchant__country")
        .filter(user=request.user)
        .exclude(status=Employee.Status.REMOVED)
        .first()
    )
    if employee is None or employee.status != Employee.Status.ACTIVE:
        raise ApiError("UNAUTHORIZED", status=401)
    c = Ctx(user=request.user, session=session, employee=employee, merchant=employee.merchant, device=session.device)
    request._welipa_ctx = c
    return c


def need(request, *any_of: str) -> Ctx:
    c = ctx(request)
    if any_of and not any(c.can(p) for p in any_of):
        raise Forbidden()
    return c


def merchant_of(c: Ctx):
    if c.merchant is None:
        raise NotFound("No business set up yet")
    return c.merchant


def validate(serializer_cls, data, *, partial: bool = False) -> dict:
    s = serializer_cls(data=data if data is not None else {}, partial=partial)
    if not s.is_valid():
        raise Validation("Some fields are not valid.", {"fields": s.errors})
    return s.validated_data


def idempotency_key(request) -> str:
    key = request.headers.get("Idempotency-Key", "").strip()
    if not key:
        raise Validation("Idempotency-Key header is required")
    if len(key) > 100:
        raise Validation("Idempotency-Key is too long")
    return key


class Api(APIView):
    """Base view: JSON in, JSON out, authenticated unless a view says otherwise."""


class DecimalString(serializers.CharField):
    """Amount as a decimal string. JSON numbers are refused (they may already be floats)."""

    def to_internal_value(self, data):
        if not isinstance(data, str):
            raise serializers.ValidationError('Send amounts as strings, e.g. "1500.00".')
        return super().to_internal_value(data)


E164 = r"^\+\d{10,15}$"
