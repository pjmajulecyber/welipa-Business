from django.utils import timezone

from apps.audit import services as audit
from common.exceptions import ApiError
from integrations.base.adapters import IntegrationPending, ProviderError, ProviderUnreachable

from .registry import Unavailable, providers_for, resolve


def register_device(c, device, attestation: str, request=None):
    """Pass the SDK's attestation to the SoftPOS partner; the partner's answer sets the state."""
    merchant = c.merchant
    providers = providers_for(merchant, "CARD_SOFTPOS")
    last = None
    for p in providers:
        try:
            r = resolve(merchant, p, "card", device.branch)
            reg = r.adapter.register_device(device, attestation, r.config)
        except (Unavailable, IntegrationPending) as e:
            last = getattr(e, "note", str(e))
            continue
        except ProviderUnreachable:
            raise ApiError("PROVIDER_UNAVAILABLE", "The Tap to Pay partner is not responding. Try again shortly.", status=503)
        except ProviderError as e:
            last = e.message
            continue
        device.softpos = reg.status
        device.softpos_reason = reg.reason
        device.softpos_terminal_id = reg.terminal_id
        device.save(update_fields=["softpos", "softpos_reason", "softpos_terminal_id"])
        if reg.status != "ACTIVE":
            raise ApiError("DEVICE_NOT_ELIGIBLE", reg.reason or "This device can't be used for Tap to Pay.", status=422)
        audit.by_staff(
            c,
            request,
            "device.softpos_activated",
            obj=device,
            activity="DEVICE_REGISTERED",
            detail=f"Tap to Pay activated on {device.name}",
            branch=device.branch,
            data={"provider": p.id, "sandbox": r.sandbox},
        )
        return device
    device.softpos_reason = last or "Tap to Pay is not available for this business yet."
    device.save(update_fields=["softpos_reason"])
    raise ApiError(
        "DEVICE_NOT_ELIGIBLE",
        device.softpos_reason,
        status=422,
        details={"reason": "INTEGRATION_PENDING", "at": timezone.now().isoformat()},
    )
