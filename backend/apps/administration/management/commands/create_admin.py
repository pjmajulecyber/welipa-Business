import getpass

from django.core.management.base import BaseCommand, CommandError

from apps.administration.services import create_admin
from common.exceptions import ApiError


class Command(BaseCommand):
    help = "Create (or reset) a WELIPA operator account with TOTP MFA. Prints the TOTP secret once."

    def add_arguments(self, parser):
        parser.add_argument("phone", help="E.164 phone, e.g. +254700000001")
        parser.add_argument(
            "--roles", default="SUPERADMIN", help="Comma-separated: SUPERADMIN, COMPLIANCE, OPERATIONS, FINANCE, SECURITY, SUPPORT"
        )
        parser.add_argument("--password", help="Omit to be prompted (recommended)")

    def handle(self, phone, roles, password=None, **_):
        password = password or getpass.getpass("Password (12+ characters): ")
        try:
            u, secret = create_admin(phone, password, [r.strip().upper() for r in roles.split(",") if r.strip()])
        except ApiError as e:
            raise CommandError(e.message) from e
        self.stdout.write(self.style.SUCCESS(f"Admin {u.phone} ready ({roles})."))
        self.stdout.write("Add this TOTP secret to an authenticator app now. It is not shown again:")
        self.stdout.write(f"  {secret}")
        self.stdout.write(f"  otpauth://totp/WELIPA%20Business:{u.phone}?secret={secret}&issuer=WELIPA%20Business")
