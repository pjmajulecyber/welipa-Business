"""
One error envelope for the whole API, matching the app's contract:

    {"error": {"code": "KYB_REQUIRED", "message": "...", "details": {...}}}

Codes are the app's ApiErrorCode values so the client can react to them (src/api/schemas/common.ts).
"""

import logging

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.http import Http404

log = logging.getLogger("welipa.api")


class ApiError(Exception):
    status = 400
    code = "VALIDATION"

    def __init__(self, code: str | None = None, message: str | None = None, *, status: int | None = None, details: dict | None = None):
        self.code = code or self.code
        self.message = message
        self.status = status or self.status
        self.details = details or {}
        super().__init__(message or self.code)


def NotFound(message: str | None = None) -> ApiError:  # noqa: N802
    return ApiError("NOT_FOUND", message, status=404)


def Forbidden(message: str | None = "You do not have permission to do this.") -> ApiError:  # noqa: N802
    return ApiError("FORBIDDEN", message, status=403)


def Conflict(message: str | None = None, details: dict | None = None) -> ApiError:  # noqa: N802
    return ApiError("CONFLICT", message, status=409, details=details)


def Validation(message: str | None = None, details: dict | None = None) -> ApiError:  # noqa: N802
    return ApiError("VALIDATION", message, status=422, details=details)


def _body(code: str, message: str | None, details: dict | None = None) -> dict:
    err: dict = {"code": code}
    if message:
        err["message"] = message
    if details:
        err["details"] = details
    return {"error": err}


def api_exception_handler(exc, context):
    # Imported here: DRF's views module loads the authentication classes, which import this module.
    from rest_framework import exceptions as drf
    from rest_framework.response import Response
    from rest_framework.views import exception_handler

    if isinstance(exc, ApiError):
        return Response(_body(exc.code, exc.message, exc.details), status=exc.status)
    if isinstance(exc, drf.ValidationError):
        return Response(_body("VALIDATION", "Some fields are not valid.", {"fields": exc.detail}), status=422)
    if isinstance(exc, drf.NotAuthenticated | drf.AuthenticationFailed):
        code = getattr(exc, "welipa_code", "UNAUTHORIZED")
        return Response(_body(code, str(exc.detail)), status=401)
    if isinstance(exc, drf.PermissionDenied | DjangoPermissionDenied):
        return Response(_body("FORBIDDEN", "You do not have permission to do this."), status=403)
    if isinstance(exc, drf.NotFound | Http404):
        return Response(_body("NOT_FOUND", None), status=404)
    if isinstance(exc, drf.Throttled):
        return Response(_body("LIMIT_EXCEEDED", "Too many requests. Try again shortly.", {"retryAfterSeconds": exc.wait}), status=429)
    if isinstance(exc, drf.MethodNotAllowed | drf.UnsupportedMediaType | drf.ParseError):
        return Response(_body("VALIDATION", str(exc.detail)), status=exc.status_code)
    response = exception_handler(exc, context)
    if response is not None:
        return Response(_body("SERVER_ERROR", None), status=response.status_code)
    log.exception("Unhandled error", exc_info=exc)
    return Response(_body("SERVER_ERROR", "Something went wrong on our side."), status=500)
