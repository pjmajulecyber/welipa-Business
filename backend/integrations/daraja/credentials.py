"""
Where a Daraja configuration's credentials come from.

A merchant's own configuration stores them encrypted (MerchantProviderConfig). In
PAYMENT_MODE=daraja_sandbox, a configuration marked extra.credentials == "environment" uses the
Safaricom sandbox app credentials from the environment instead, so they are never copied into the
database. That is refused for anything but sandbox mode, so test credentials can never move money.
"""

from dataclasses import dataclass

from django.conf import settings

from integrations.base.adapters import ProviderError

ENVIRONMENT = "environment"


@dataclass(frozen=True)
class DarajaCredentials:
    mode: str
    consumer_key: str
    consumer_secret: str
    shortcode: str
    passkey: str
    shortcode_type: str = ""
    till_number: str = ""
    account_reference: str = ""
    initiator_name: str = ""
    security_credential: str = ""

    def __repr__(self) -> str:  # never print secrets
        return f"DarajaCredentials(mode={self.mode!r}, shortcode={self.shortcode!r})"


def uses_environment(config) -> bool:
    return bool(config is not None and (config.extra or {}).get("credentials") == ENVIRONMENT)


def missing_environment() -> list[str]:
    names = {
        "consumer_key": "DARAJA_CONSUMER_KEY",
        "consumer_secret": "DARAJA_CONSUMER_SECRET",
        "shortcode": "DARAJA_SHORTCODE",
        "passkey": "DARAJA_PASSKEY",
    }
    out = [names[k] for k, v in settings.DARAJA_SANDBOX.items() if not v]
    if not settings.DARAJA_CALLBACK_URL:
        out.append("DARAJA_CALLBACK_URL")
    return out


def credentials(config) -> DarajaCredentials:
    if isinstance(config, DarajaCredentials):
        return config
    if uses_environment(config):
        if settings.PAYMENT_MODE != "daraja_sandbox" or config.mode != "PROVIDER_SANDBOX":
            raise ProviderError("NOT_CONFIGURED", "Sandbox credentials can only be used in Daraja sandbox mode.")
        env = settings.DARAJA_SANDBOX
        return DarajaCredentials(
            mode="PROVIDER_SANDBOX",
            consumer_key=env["consumer_key"],
            consumer_secret=env["consumer_secret"],
            shortcode=env["shortcode"],
            passkey=env["passkey"],
            shortcode_type="PAYBILL",
            account_reference=config.account_reference or "",
        )
    return DarajaCredentials(
        mode=config.mode,
        consumer_key=config.consumer_key or "",
        consumer_secret=config.consumer_secret or "",
        shortcode=config.shortcode or "",
        passkey=config.passkey or "",
        shortcode_type=config.shortcode_type or "",
        till_number=config.till_number or "",
        account_reference=config.account_reference or "",
        initiator_name=config.initiator_name or "",
        security_credential=config.security_credential or "",
    )
