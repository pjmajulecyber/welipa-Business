"""
Lipa Payments SoftPOS (Tap to Pay on Android) — backend side.

STATUS: INTEGRATION PENDING. The Lipa developer documentation (docs.lipapayments.com) could not
be reached from the build environment and no partner credentials, acquiring agreement or
Kenyan certification details have been provided. Per the project rules, no endpoint, payload or
signature scheme is invented here. What the backend needs from Lipa, once access exists:

  1. Device/terminal registration from the SDK's attestation        → register_device()
  2. A per-payment SDK session or configuration for the app's SDK   → create_session()
  3. Server-side verification of the SDK result (signed or queried) → verify_result()
  4. Transaction status query and callbacks                          → query() + callback view
  5. Settlement and transaction reports for reconciliation

Until then every method raises IntegrationPending, and capabilities report CARD_SOFTPOS as
INTEGRATION_PENDING. The NFC card read itself always happens inside Lipa's certified SDK on the
phone; this backend never handles card numbers, PINs or CVV.
"""

from integrations.base.adapters import CardSoftPosAdapter, IntegrationPending

PENDING = "Tap to Pay is waiting for the Lipa Payments SoftPOS integration (documentation, credentials and Kenyan acquiring approval)."


class LipaSoftPosAdapter(CardSoftPosAdapter):
    def __init__(self, sandbox: bool):
        self.sandbox = sandbox

    def register_device(self, device, attestation, config):
        raise IntegrationPending(PENDING)

    def create_session(self, payment, config):
        raise IntegrationPending(PENDING)

    def verify_result(self, payment, sdk_result_token, config):
        raise IntegrationPending(PENDING)

    def query(self, payment, config):
        raise IntegrationPending(PENDING)
