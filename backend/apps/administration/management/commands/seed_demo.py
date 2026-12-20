from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.accounts.models import User
from apps.merchants import services as merchant_services
from apps.merchants.models import KybDocument, Merchant
from apps.team.models import Employee


class Command(BaseCommand):
    help = "Development only: an approved demo merchant (simulated providers, no real money). Sign in with the phone and OTP 123456."

    def add_arguments(self, parser):
        parser.add_argument("--phone", default="+254700000100")

    def handle(self, phone, **_):
        if settings.WELIPA_ENV in ("production", "staging") or not settings.SANDBOX_PROVIDERS_ENABLED:
            raise CommandError("seed_demo runs only in development with sandbox providers enabled.")
        user = User.objects.filter(phone=phone).first() or User.objects.create_user(phone=phone)
        emp = Employee.objects.filter(user=user).exclude(status="REMOVED").first()
        if emp and emp.merchant_id:
            self.stdout.write(f"Demo merchant already exists: {emp.merchant.trading_name} ({emp.merchant.merchant_code}).")
            return
        if emp is None:
            emp = Employee.objects.create(user=user, merchant=None, role="OWNER", status=Employee.Status.ACTIVE)
        m = merchant_services.create_merchant(
            emp,
            {
                "legalName": "Mama Mboga Traders Ltd",
                "tradingName": "Mama Mboga",
                "category": "RETAIL",
                "country": "KE",
                "city": "Nairobi",
                "address": "Moi Avenue 12",
                "ownerFirstName": "Achieng",
                "ownerLastName": "Otieno",
            },
        )
        for t in KybDocument.Type.values:
            KybDocument.objects.update_or_create(
                merchant=m, type=t, defaults={"status": "ACCEPTED", "submitted_at": timezone.now(), "file_name": "demo.pdf"}
            )
        m.refresh_from_db()
        if m.status == Merchant.Status.REGISTERED:
            merchant_services.transition(m, Merchant.Status.UNDER_REVIEW, reason="Demo seed")
        if m.status == Merchant.Status.PENDING_VERIFICATION:
            merchant_services.transition(m, Merchant.Status.UNDER_REVIEW, reason="Demo seed")
        merchant_services.transition(m, Merchant.Status.APPROVED, reason="Demo seed (development)")
        self.stdout.write(
            self.style.SUCCESS(f"Demo merchant {m.trading_name} ({m.merchant_code}) approved. Sign in with {phone}, code 123456.")
        )
