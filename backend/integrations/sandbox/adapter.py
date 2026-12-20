"""
Simulated providers for development and automated tests ONLY. Never available in production
(settings.SANDBOX_PROVIDERS_ENABLED is forced off) and every payment they touch is marked
sandbox=true, with DEMO- style references. No provider is called and no money moves.

Mobile money outcomes are chosen by the customer phone number's last digits:
  …0001 customer cancels · …0002 insufficient funds · …0003 callback lost (status query finds it paid)
  …0004 duplicate callback · …0005 provider never answers (stays unresolved → reconciliation)
  anything else succeeds after ~9 seconds.
Card (demo SoftPOS SDK) tokens: "demo-sdk.<VISA|MASTERCARD>.<last4>"; last4 0002 → declined,
0005 → acquirer timeout (unknown). Device attestation "demo-attestation.eligible…" → ACTIVE.
"""

import hashlib
from decimal import Decimal

from django.utils import timezone

from common import refs
from integrations.base.adapters import (
    CardSoftPosAdapter,
    DeviceRegistration,
    InitResult,
    MobileMoneyAdapter,
    ProviderError,
    QrAdapter,
    StatusResult,
)

CUSTOMERS = ["JOHN K.", "MARY W.", "ESTHER N.", "PETER O.", "FAITH M.", "DAVID A."]
CONFIRM_AFTER = 9  # seconds
QR_PAID_AFTER = 15


def _elapsed(payment) -> float:
    return (timezone.now() - payment.created_at).total_seconds()


def _customer(payment) -> str:
    return CUSTOMERS[int(hashlib.sha256(str(payment.id).encode()).hexdigest(), 16) % len(CUSTOMERS)]


def scenario_of(payment) -> str:
    tail = (payment.sandbox_hint or "")[-4:]
    return {"0001": "cancelled", "0002": "insufficient", "0003": "lost_callback", "0004": "duplicate", "0005": "no_answer"}.get(
        tail, "success"
    )


class SandboxMobileMoney(MobileMoneyAdapter):
    sandbox = True

    def initiate_collection(self, payment, config, customer_phone, callback_url) -> InitResult:
        return InitResult(True, f"ws_CO_SBX_{refs.code(12)}", f"SBX-{refs.code(8)}", "Success. Request accepted for processing (simulated)")

    def callback_due(self, payment) -> dict | None:
        """The simulated provider 'sends' its callback once the customer would have answered."""
        sc = scenario_of(payment)
        if sc in ("lost_callback", "no_answer") or _elapsed(payment) < CONFIRM_AFTER:
            return None
        code = {"cancelled": 1032, "insufficient": 1}.get(sc, 0)
        cb = {
            "MerchantRequestID": payment.merchant_request_id,
            "CheckoutRequestID": payment.provider_request_id,
            "ResultCode": code,
            "ResultDesc": "The service request is processed successfully." if code == 0 else "Simulated failure",
        }
        if code == 0:
            cb["CallbackMetadata"] = {
                "Item": [
                    {"Name": "Amount", "Value": float(payment.amount)},
                    {"Name": "MpesaReceiptNumber", "Value": self.receipt(payment)},
                    {"Name": "TransactionDate", "Value": int(timezone.now().strftime("%Y%m%d%H%M%S"))},
                ]
            }
        return {"Body": {"stkCallback": cb}}

    def receipt(self, payment) -> str:
        return "DEMO" + hashlib.sha256(str(payment.id).encode()).hexdigest()[:6].upper()

    def query(self, payment, config) -> StatusResult:
        sc = scenario_of(payment)
        if sc == "no_answer":
            return StatusResult("UNKNOWN")
        if _elapsed(payment) < CONFIRM_AFTER:
            return StatusResult("PENDING")
        if sc == "cancelled":
            return StatusResult(
                "FAILED", failure_code="CUSTOMER_CANCELLED", failure_reason="The customer cancelled the request on their phone."
            )
        if sc == "insufficient":
            return StatusResult(
                "FAILED", failure_code="INSUFFICIENT_FUNDS", failure_reason="The customer does not have enough money in their account."
            )
        return StatusResult("SUCCESSFUL", provider_reference=self.receipt(payment), amount=payment.amount, customer_name=_customer(payment))


class SandboxSoftPos(CardSoftPosAdapter):
    sandbox = True

    def register_device(self, device, attestation, config) -> DeviceRegistration:
        if attestation.startswith("demo-attestation.eligible"):
            return DeviceRegistration("ACTIVE", None, f"DEMO-TID-{refs.code(6)}")
        return DeviceRegistration("NOT_ELIGIBLE", "The SoftPOS partner could not verify this device's security.")

    def create_session(self, payment, config) -> str:
        return f"sps_demo_{refs.code(16)}"

    def verify_result(self, payment, token, config) -> StatusResult:
        # "demo-sdk.<SCHEME>.<last4>[.<per-tap nonce>]": the app's demo SDK adds a nonce so each tap is unique.
        parts = token.split(".")
        if len(parts) not in (3, 4) or parts[0] != "demo-sdk":
            raise ProviderError("INVALID_RESULT", "The card result could not be verified.")
        scheme = parts[1] if parts[1] in ("VISA", "MASTERCARD") else "OTHER"
        last4 = parts[2] if parts[2].isdigit() and len(parts[2]) == 4 else ""
        if last4 == "0002":
            return StatusResult(
                "FAILED",
                failure_code="CARD_DECLINED",
                failure_reason="The card issuer declined the payment. Ask for another card or payment method.",
                card_scheme=scheme,
                card_last4=last4,
            )
        if last4 == "0005":
            return StatusResult("UNKNOWN", card_scheme=scheme, card_last4=last4)
        return StatusResult(
            "SUCCESSFUL", provider_reference=f"DEMO-AUTH{refs.code(6)}", amount=payment.amount, card_scheme=scheme, card_last4=last4
        )

    def query(self, payment, config) -> StatusResult:
        # A timed-out demo authorisation resolves as approved on the next status query.
        return StatusResult(
            "SUCCESSFUL",
            provider_reference=f"DEMO-AUTH{refs.code(6)}",
            amount=payment.amount,
            card_scheme=payment.card_scheme or "OTHER",
            card_last4=payment.card_last4 or "",
        )


def _tlv(tag: str, value: str) -> str:
    return f"{tag}{len(value):02d}{value}"


def _crc16(data: str) -> str:
    crc = 0xFFFF
    for ch in data:
        crc ^= ord(ch) << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return f"{crc:04X}"


def demo_qr(merchant_ref: str, name: str, city: str, amount: Decimal | None = None, reference: str | None = None) -> str:
    """EMVCo-style TLV for demos. NOT a KE-QR/TANQR payload (those need scheme participation)."""
    body = (
        _tlv("00", "01")
        + _tlv("01", "12" if amount else "11")
        + _tlv("26", _tlv("00", "com.welipa.demo") + _tlv("01", merchant_ref[:40]))
        + _tlv("52", "5411")
        + _tlv("53", "404")
        + (_tlv("54", f"{amount:.2f}") if amount else "")
        + _tlv("58", "KE")
        + _tlv("59", name[:25])
        + _tlv("60", city[:15])
        + (_tlv("62", _tlv("05", reference[:25])) if reference else "")
        + "6304"
    )
    return body + _crc16(body)


class SandboxQr(QrAdapter):
    sandbox = True

    def dynamic_qr(self, payment, config):
        m = payment.merchant
        return demo_qr(str(m.id), m.trading_name, m.city, payment.amount, payment.reference), "WELIPA"

    def static_qr(self, merchant, branch, config):
        return demo_qr(f"{merchant.id}:{branch.id}", merchant.trading_name, branch.city), "WELIPA"

    def query(self, payment, config) -> StatusResult:
        if _elapsed(payment) < QR_PAID_AFTER:
            return StatusResult("PENDING")
        return StatusResult(
            "SUCCESSFUL",
            provider_reference="DEMO" + hashlib.sha256(str(payment.id).encode()).hexdigest()[:6].upper(),
            amount=payment.amount,
            customer_name=_customer(payment),
        )
