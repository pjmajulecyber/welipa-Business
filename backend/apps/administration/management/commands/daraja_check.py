"""
Check the Daraja sandbox set-up without revealing any secret:
  python manage.py daraja_check            # configuration + OAuth
Payments themselves are tested through the API so they are real WELIPA records.
"""

import time

from django.conf import settings
from django.core.cache import cache
from django.core.management.base import BaseCommand, CommandError

from integrations.base.adapters import ProviderError, ProviderUnreachable
from integrations.daraja import client
from integrations.daraja.credentials import DarajaCredentials, missing_environment


class Command(BaseCommand):
    help = "Verify Daraja sandbox configuration (names only) and OAuth. Never prints secret values."

    def handle(self, **_):
        ok = self.style.SUCCESS
        self.stdout.write(f"PAYMENT_MODE={settings.PAYMENT_MODE}  DARAJA_ENVIRONMENT={settings.DARAJA_ENVIRONMENT}")
        self.stdout.write(f"Daraja base URL: {settings.DARAJA_BASE_URLS['sandbox']}")
        missing = missing_environment()
        for name in ("DARAJA_CONSUMER_KEY", "DARAJA_CONSUMER_SECRET", "DARAJA_SHORTCODE", "DARAJA_PASSKEY", "DARAJA_CALLBACK_URL"):
            self.stdout.write(f"  {name}: {'MISSING' if name in missing else 'present'}")
        if settings.PAYMENT_MODE != "daraja_sandbox":
            raise CommandError("PAYMENT_MODE is not daraja_sandbox")
        if missing:
            raise CommandError("Missing: " + ", ".join(missing))
        cb = settings.DARAJA_CALLBACK_URL
        if not cb.startswith("https://"):
            self.stdout.write(self.style.WARNING("  DARAJA_CALLBACK_URL is not HTTPS: Safaricom will not deliver callbacks"))
        if "your-domain" in cb or "example" in cb:
            self.stdout.write(
                self.style.WARNING("  DARAJA_CALLBACK_URL is a placeholder: callbacks cannot arrive; payments resolve by status query")
            )
        env = settings.DARAJA_SANDBOX
        creds = DarajaCredentials(
            mode="PROVIDER_SANDBOX",
            consumer_key=env["consumer_key"],
            consumer_secret=env["consumer_secret"],
            shortcode=env["shortcode"],
            passkey=env["passkey"],
            shortcode_type="PAYBILL",
        )
        cache.delete(client._token_key(creds))
        t0 = time.monotonic()
        try:
            tok = client.access_token(creds)
        except ProviderUnreachable as e:
            raise CommandError(f"OAuth: Safaricom unreachable ({e})") from e
        except ProviderError as e:
            raise CommandError(f"OAuth failed: {e.code} {e.message}") from e
        self.stdout.write(
            ok(
                f"OAuth: access token received ({len(tok)} chars, {int((time.monotonic() - t0) * 1000)} ms); cached until shortly before expiry"
            )
        )
        again = client.access_token(creds)
        self.stdout.write(ok("Token cache: reused") if again == tok else self.style.WARNING("Token cache: not reused"))
