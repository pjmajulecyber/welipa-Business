import hashlib
import json

from django.db import IntegrityError, transaction

from common.exceptions import Conflict

from .models import IdempotencyRecord


def fingerprint(body) -> str:
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()


def lookup(merchant, scope: str, key: str, body) -> IdempotencyRecord | None:
    """The earlier record for this key, or None. Same key + different body → CONFLICT."""
    rec = IdempotencyRecord.objects.filter(merchant=merchant, scope=scope, key=key).first()
    if rec and rec.fingerprint != fingerprint(body):
        raise Conflict("This Idempotency-Key was used for a different request")
    return rec


def remember(merchant, scope: str, key: str, body, resource_id) -> IdempotencyRecord:
    """Called inside the transaction that creates the resource, so both commit or neither does."""
    try:
        with transaction.atomic():
            return IdempotencyRecord.objects.create(
                merchant=merchant, scope=scope, key=key, fingerprint=fingerprint(body), resource_id=str(resource_id)
            )
    except IntegrityError:
        # A concurrent request with the same key won the race.
        raise Conflict("A request with this Idempotency-Key is already being processed. Check its status.")
