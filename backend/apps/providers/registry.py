"""
Which adapter (if any) may serve a merchant at a provider right now. Fails closed: production
needs an approved provider, a live market, the merchant's own ACTIVE configuration with its
credentials, and an implemented adapter. Simulation exists only where settings allow it.
"""

from dataclasses import dataclass

from django.conf import settings
from django.db.models import Q

from integrations.base.adapters import IntegrationPending

from .models import MerchantProviderConfig, Provider

M = MerchantProviderConfig.Mode


@dataclass
class Resolved:
    provider: Provider
    config: MerchantProviderConfig | None
    adapter: object
    sandbox: bool


class Unavailable(Exception):
    def __init__(self, reason: str, note: str):
        super().__init__(note)
        self.reason = reason  # INTEGRATION_PENDING | PROVIDER_DOWN | NOT_APPROVED
        self.note = note


def config_for(merchant, provider: Provider, branch=None) -> MerchantProviderConfig | None:
    qs = MerchantProviderConfig.objects.filter(merchant=merchant, provider=provider).filter(Q(branch=branch) | Q(branch__isnull=True))
    return (
        qs.order_by("branch_id").first() if branch is None else (qs.filter(branch=branch).first() or qs.filter(branch__isnull=True).first())
    )


def _adapter(provider: Provider, kind: str, sandbox: bool):
    from integrations.daraja.adapter import DarajaAdapter
    from integrations.lipa.adapter import LipaSoftPosAdapter

    if provider.integration == Provider.Integration.DARAJA and kind == "mobile_money":
        return DarajaAdapter(sandbox)
    if provider.integration == Provider.Integration.LIPA_SOFTPOS and kind == "card":
        return LipaSoftPosAdapter(sandbox)
    raise IntegrationPending(f"{provider.label}: no {kind.replace('_', ' ')} integration has been built yet.")


def _simulated(kind: str):
    from integrations.sandbox.adapter import SandboxMobileMoney, SandboxQr, SandboxSoftPos

    return {"mobile_money": SandboxMobileMoney, "card": SandboxSoftPos, "qr": SandboxQr}[kind]()


def resolve(merchant, provider: Provider, kind: str, branch=None) -> Resolved:
    if provider.status == Provider.Status.SUSPENDED:
        raise Unavailable("INTEGRATION_PENDING", f"{provider.label} is suspended.")
    if provider.health == Provider.Health.DOWN:
        raise Unavailable("PROVIDER_DOWN", "Not responding right now")
    cfg = config_for(merchant, provider, branch)
    if cfg is not None and cfg.status != MerchantProviderConfig.Status.ACTIVE:
        if cfg.mode != M.SIMULATED:
            raise Unavailable("INTEGRATION_PENDING", f"{provider.label} set-up for this business is not active yet.")
        cfg = None
    if cfg is None or cfg.mode == M.SIMULATED:
        if settings.SANDBOX_PROVIDERS_ENABLED and provider.simulatable:
            return Resolved(provider, cfg, _simulated(kind), True)
        raise Unavailable("INTEGRATION_PENDING", "Not set up for this business yet")
    if cfg.mode == M.PROVIDER_SANDBOX:
        if settings.WELIPA_ENV == "production":
            raise Unavailable("INTEGRATION_PENDING", "Provider test credentials cannot be used in production.")
        try:
            return Resolved(provider, cfg, _adapter(provider, kind, True), True)
        except IntegrationPending as e:
            raise Unavailable("INTEGRATION_PENDING", str(e))
    # PRODUCTION
    if not (provider.production_approved and provider.status == Provider.Status.LIVE):
        raise Unavailable("INTEGRATION_PENDING", provider.approval_note or f"{provider.label} is not approved for live payments yet.")
    if not merchant.country.live_payments:
        raise Unavailable("NOT_APPROVED", "Live payments are not approved in this market yet.")
    try:
        return Resolved(provider, cfg, _adapter(provider, kind, False), False)
    except IntegrationPending as e:
        raise Unavailable("INTEGRATION_PENDING", str(e))


def providers_for(merchant, method: str):
    return [
        p
        for p in Provider.objects.filter(country=merchant.country).exclude(category=Provider.Category.CARD_SCHEME).order_by("priority")
        if method in p.methods
    ]


KIND = {"MOBILE_MONEY": "mobile_money", "PAYMENT_LINK": "mobile_money", "CARD_SOFTPOS": "card", "QR": "qr"}
