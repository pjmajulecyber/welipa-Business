"""
Safaricom Daraja (M-Pesa) client: OAuth, Lipa na M-Pesa Online (STK Push), STK Push query,
C2B URL registration and Transaction Status. Credentials come from the merchant's own
configuration (MerchantProviderConfig), or in Daraja sandbox mode from the environment's sandbox
app credentials (see credentials.py). Secrets are never logged.

Reference: Safaricom Daraja API documentation (developer.safaricom.co.ke).
B2C and B2B are out of scope for Welipa Business.
"""

import base64
import logging
from datetime import datetime
from zoneinfo import ZoneInfo

import requests
from django.conf import settings
from django.core.cache import cache

from common.crypto import hash_secret
from integrations.base.adapters import ProviderError, ProviderUnreachable

from .credentials import credentials

log = logging.getLogger("welipa.daraja")
INVALID_TOKEN = "404.001.03"
EAT = ZoneInfo("Africa/Nairobi")


def base_url(config) -> str:
    env = "production" if config.mode == "PRODUCTION" else "sandbox"
    return settings.DARAJA_BASE_URLS[env]


def timestamp(now: datetime | None = None) -> str:
    return (now or datetime.now(EAT)).astimezone(EAT).strftime("%Y%m%d%H%M%S")


def stk_password(shortcode: str, passkey: str, ts: str) -> str:
    return base64.b64encode(f"{shortcode}{passkey}{ts}".encode()).decode()


def _require(config, *fields):
    missing = [f for f in fields if not getattr(config, f)]
    if missing:
        raise ProviderError("NOT_CONFIGURED", f"M-Pesa is not fully set up for this business ({', '.join(missing)} missing).")


def _token_key(config) -> str:
    # Keyed hash of the consumer key: the cache never holds the credential itself.
    return "daraja:token:" + hash_secret(f"{config.mode}:{config.consumer_key}")[:32]


def access_token(config) -> str:
    config = credentials(config)
    _require(config, "consumer_key", "consumer_secret")
    key = _token_key(config)
    cached = cache.get(key)
    if cached:
        return cached
    basic = base64.b64encode(f"{config.consumer_key}:{config.consumer_secret}".encode()).decode()
    try:
        r = requests.get(
            f"{base_url(config)}/oauth/v1/generate",
            params={"grant_type": "client_credentials"},
            headers={"Authorization": f"Basic {basic}"},
            timeout=settings.PROVIDER_HTTP_TIMEOUT,
        )
    except requests.RequestException as e:
        raise ProviderUnreachable(f"Daraja OAuth unreachable: {type(e).__name__}") from e
    if r.status_code >= 500:
        raise ProviderUnreachable(f"Daraja OAuth {r.status_code}")
    if r.status_code != 200:
        raise ProviderError("AUTH_FAILED", "M-Pesa rejected the business credentials.", {"status": r.status_code})
    data = r.json()
    tok = data.get("access_token")
    if not tok:
        raise ProviderError("AUTH_FAILED", "M-Pesa returned no access token.")
    ttl = max(60, int(data.get("expires_in", 3599)) - 60)
    cache.set(key, tok, ttl)
    return tok


def _post(config, path: str, payload: dict, *, _retried: bool = False) -> dict:
    config = credentials(config)
    tok = access_token(config)
    try:
        r = requests.post(
            f"{base_url(config)}{path}", json=payload, headers={"Authorization": f"Bearer {tok}"}, timeout=settings.PROVIDER_HTTP_TIMEOUT
        )
    except requests.Timeout as e:
        raise ProviderUnreachable("Daraja timeout") from e
    except requests.RequestException as e:
        raise ProviderUnreachable(f"Daraja unreachable: {type(e).__name__}") from e
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code >= 500 and not data.get("errorCode"):
        raise ProviderUnreachable(f"Daraja {r.status_code}")
    # Daraja reports a bad token as HTTP 401 or as errorCode 404.001.03 ("Invalid Access Token").
    if (r.status_code == 401 or data.get("errorCode") == INVALID_TOKEN) and not _retried:
        # Token expired or revoked early: drop it, fetch a new one and retry once.
        cache.delete(_token_key(config))
        return _post(config, path, payload, _retried=True)
    return {"_status": r.status_code, **data}


def stk_push(
    config, *, amount: int, phone_msisdn: str, callback_url: str, account_reference: str, description: str, ts: str | None = None
) -> dict:
    config = credentials(config)
    _require(config, "shortcode", "passkey")
    ts = ts or timestamp()
    till = config.shortcode_type == "TILL"
    payload = {
        "BusinessShortCode": config.shortcode,
        "Password": stk_password(config.shortcode, config.passkey, ts),
        "Timestamp": ts,
        "TransactionType": "CustomerBuyGoodsOnline" if till else "CustomerPayBillOnline",
        "Amount": amount,
        "PartyA": phone_msisdn,
        "PartyB": (config.till_number or config.shortcode) if till else config.shortcode,
        "PhoneNumber": phone_msisdn,
        "CallBackURL": callback_url,
        "AccountReference": account_reference[:12],
        "TransactionDesc": (description or "Payment")[:13],
    }
    return _post(config, "/mpesa/stkpush/v1/processrequest", payload)


def stk_query(config, checkout_request_id: str, ts: str | None = None) -> dict:
    config = credentials(config)
    _require(config, "shortcode", "passkey")
    ts = ts or timestamp()
    payload = {
        "BusinessShortCode": config.shortcode,
        "Password": stk_password(config.shortcode, config.passkey, ts),
        "Timestamp": ts,
        "CheckoutRequestID": checkout_request_id,
    }
    return _post(config, "/mpesa/stkpushquery/v1/query", payload)


def c2b_register(config, confirmation_url: str, validation_url: str) -> dict:
    config = credentials(config)
    _require(config, "shortcode")
    payload = {
        "ShortCode": config.shortcode,
        "ResponseType": "Cancelled",
        "ConfirmationURL": confirmation_url,
        "ValidationURL": validation_url,
    }
    path = "/mpesa/c2b/v2/registerurl" if config.mode == "PRODUCTION" else "/mpesa/c2b/v1/registerurl"
    return _post(config, path, payload)


def transaction_status(config, *, transaction_id: str, result_url: str, timeout_url: str) -> dict:
    config = credentials(config)
    _require(config, "shortcode", "initiator_name", "security_credential")
    payload = {
        "Initiator": config.initiator_name,
        "SecurityCredential": config.security_credential,
        "CommandID": "TransactionStatusQuery",
        "TransactionID": transaction_id,
        "PartyA": config.shortcode,
        "IdentifierType": "4",
        "ResultURL": result_url,
        "QueueTimeOutURL": timeout_url,
        "Remarks": "Status check",
        "Occasion": "",
    }
    return _post(config, "/mpesa/transactionstatus/v1/query", payload)
