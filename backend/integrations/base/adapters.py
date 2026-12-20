"""
Provider adapter interfaces. The payment engine talks only to these; each provider lives in its
own package. Adapters never decide that a payment is SUCCESSFUL: they report what the provider
said, and the engine applies the verification rules.
"""

from dataclasses import dataclass, field
from decimal import Decimal


class IntegrationPending(Exception):
    """The provider's documentation, access or contract is not available yet."""


class ProviderError(Exception):
    """The provider refused or failed in a way that is certain (no money moved)."""

    def __init__(self, code: str, message: str, raw: dict | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.raw = raw or {}


class ProviderUnreachable(Exception):
    """Timeout, network failure or 5xx: the outcome is UNKNOWN and must be queried later."""


@dataclass
class InitResult:
    accepted: bool  # provider acknowledged the request (NOT a payment)
    provider_request_id: str = ""
    merchant_request_id: str = ""
    message: str = ""
    raw: dict = field(default_factory=dict)


@dataclass
class StatusResult:
    state: str  # SUCCESSFUL | FAILED | PENDING | UNKNOWN
    provider_reference: str = ""
    amount: Decimal | None = None
    failure_code: str = ""
    failure_reason: str = ""
    customer_name: str = ""
    card_scheme: str = ""
    card_last4: str = ""
    raw: dict = field(default_factory=dict)


@dataclass
class DeviceRegistration:
    status: str  # ACTIVE | PENDING_ACTIVATION | NOT_ELIGIBLE
    reason: str | None = None
    terminal_id: str = ""


class MobileMoneyAdapter:
    sandbox = False

    def initiate_collection(self, payment, config, customer_phone: str, callback_url: str) -> InitResult:
        raise NotImplementedError

    def query(self, payment, config) -> StatusResult:
        raise NotImplementedError


class CardSoftPosAdapter:
    sandbox = False

    def register_device(self, device, attestation: str, config) -> DeviceRegistration:
        raise NotImplementedError

    def create_session(self, payment, config) -> str:
        raise NotImplementedError

    def verify_result(self, payment, sdk_result_token: str, config) -> StatusResult:
        raise NotImplementedError

    def query(self, payment, config) -> StatusResult:
        raise NotImplementedError


class QrAdapter:
    sandbox = False

    def dynamic_qr(self, payment, config) -> tuple[str, str]:
        raise NotImplementedError

    def static_qr(self, merchant, branch, config) -> tuple[str, str]:
        raise NotImplementedError

    def query(self, payment, config) -> StatusResult:
        raise NotImplementedError
