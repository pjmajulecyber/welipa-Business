from decimal import Decimal

from common.phone import msisdn
from integrations.base.adapters import InitResult, MobileMoneyAdapter, ProviderError, StatusResult

from . import client

# STK result codes (ResultCode in the callback and in the STK query response).
RESULT_CODES = {
    "0": ("SUCCESSFUL", "", ""),
    "1": ("FAILED", "INSUFFICIENT_FUNDS", "The customer does not have enough money in their M-Pesa account."),
    "1032": ("FAILED", "CUSTOMER_CANCELLED", "The customer cancelled the request on their phone."),
    "1037": ("FAILED", "CUSTOMER_UNREACHABLE", "The customer's phone could not be reached. Ask them to check it is on and try again."),
    "1025": ("FAILED", "PROVIDER_ERROR", "M-Pesa could not send the request. Try again."),
    "1001": ("FAILED", "CUSTOMER_BUSY", "The customer has another M-Pesa transaction in progress."),
    "2001": ("FAILED", "WRONG_PIN", "The customer entered a wrong M-Pesa PIN."),
    "1019": ("FAILED", "EXPIRED", "The request expired before the customer responded."),
    "9999": ("FAILED", "PROVIDER_ERROR", "M-Pesa could not complete the request."),
}
# STK Push request refused before any prompt was sent (no money moved), in words a cashier can act on.
REQUEST_ERRORS = {
    "404.001.03": "M-Pesa did not accept WELIPA's access for this business. No prompt was sent. Use another payment method.",
    "400.002.02": "M-Pesa rejected the request details. No prompt was sent.",
    "500.001.1001": "M-Pesa is busy with another request for this customer. Wait a moment, then try again.",
    "500.003.02": "M-Pesa is receiving too many requests. Wait a moment, then try again.",
}
# STK query: "The transaction is being processed".
STILL_PROCESSING = {"500.001.1001"}


def interpret(result_code, result_desc: str = "") -> tuple[str, str, str]:
    code = str(result_code).strip()
    if code in RESULT_CODES:
        return RESULT_CODES[code]
    return ("FAILED", f"MPESA_{code}", result_desc or "M-Pesa did not complete the payment.")


def callback_items(stk_callback: dict) -> dict:
    items = ((stk_callback.get("CallbackMetadata") or {}).get("Item")) or []
    return {i.get("Name"): i.get("Value") for i in items if isinstance(i, dict)}


class DarajaAdapter(MobileMoneyAdapter):
    def __init__(self, sandbox: bool):
        self.sandbox = sandbox

    def initiate_collection(self, payment, config, customer_phone, callback_url) -> InitResult:
        amount = payment.amount
        if amount != amount.to_integral_value():
            raise ProviderError("INVALID_AMOUNT", "M-Pesa accepts whole shillings only.")
        data = client.stk_push(
            config,
            amount=int(amount),
            phone_msisdn=msisdn(customer_phone),
            callback_url=callback_url,
            account_reference=config.account_reference or payment.reference[-12:],
            description=payment.reference,
        )
        if str(data.get("ResponseCode", "")) == "0" and data.get("CheckoutRequestID"):
            return InitResult(
                True, data["CheckoutRequestID"], data.get("MerchantRequestID", ""), data.get("CustomerMessage", ""), _redact(data)
            )
        code = str(data.get("errorCode") or data.get("ResponseCode") or "REJECTED")
        message = REQUEST_ERRORS.get(code) or data.get("errorMessage") or data.get("ResponseDescription") or "M-Pesa refused the request."
        raise ProviderError(code, message, _redact(data))

    def query(self, payment, config) -> StatusResult:
        data = client.stk_query(config, payment.provider_request_id)
        if data.get("errorCode") in STILL_PROCESSING:
            return StatusResult("PENDING", raw=_redact(data))
        if "ResultCode" not in data:
            return StatusResult("UNKNOWN", raw=_redact(data))
        state, code, reason = interpret(data.get("ResultCode"), data.get("ResultDesc", ""))
        # The STK query does not return the M-Pesa receipt number; the callback does.
        return StatusResult(state, failure_code=code, failure_reason=reason, raw=_redact(data))


def _redact(d: dict) -> dict:
    return {k: v for k, v in d.items() if k not in {"Password", "PhoneNumber", "PartyA"}}


def parse_amount(v) -> Decimal | None:
    try:
        return Decimal(str(v))
    except Exception:
        return None
