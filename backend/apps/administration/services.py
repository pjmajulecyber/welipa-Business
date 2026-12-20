from django.db import transaction

from apps.accounts.models import User
from common import totp
from common.exceptions import Validation

from .models import ADMIN_ROLES, AdminProfile


@transaction.atomic
def create_admin(phone: str, password: str, roles: list[str]) -> tuple[User, str]:
    """An operator account. Returns the user and the TOTP secret (shown once, for the authenticator app)."""
    if len(password) < 12:
        raise Validation("Admin passwords must be at least 12 characters.")
    unknown = [r for r in roles if r not in ADMIN_ROLES]
    if unknown or not roles:
        raise Validation(f"Unknown admin roles: {unknown}")
    u = User.objects.filter(phone=phone).first() or User.objects.create_user(phone=phone)
    u.is_staff = True
    u.set_password(password)
    secret = totp.new_secret()
    u.mfa_secret = secret
    u.save()
    AdminProfile.objects.update_or_create(user=u, defaults={"roles": roles, "active": True})
    return u, secret
