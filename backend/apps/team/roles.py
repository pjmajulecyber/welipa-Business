"""
Merchant roles and permissions. The backend owns this mapping; GET /me returns each employee's
effective permissions and every endpoint checks them again. The app's copy
(src/domain/roles.ts) only explains roles on screen.
"""

PERMISSIONS = [
    "ACCEPT_PAYMENTS",
    "VIEW_OWN_TRANSACTIONS",
    "VIEW_BRANCH_TRANSACTIONS",
    "VIEW_ALL_TRANSACTIONS",
    "ISSUE_REFUNDS",
    "MANAGE_PAYMENT_LINKS",
    "VIEW_REPORTS",
    "VIEW_SETTLEMENTS",
    "MANAGE_SETTLEMENT_ACCOUNTS",
    "RECONCILE",
    "MANAGE_BRANCHES",
    "MANAGE_TEAM",
    "MANAGE_DEVICES",
    "MANAGE_BUSINESS",
]

ROLES = ["OWNER", "ADMIN", "BRANCH_MANAGER", "CASHIER", "ACCOUNTANT"]

ROLE_PERMISSIONS: dict[str, list[str]] = {
    "OWNER": [
        "ACCEPT_PAYMENTS",
        "VIEW_ALL_TRANSACTIONS",
        "ISSUE_REFUNDS",
        "MANAGE_PAYMENT_LINKS",
        "VIEW_REPORTS",
        "VIEW_SETTLEMENTS",
        "MANAGE_SETTLEMENT_ACCOUNTS",
        "RECONCILE",
        "MANAGE_BRANCHES",
        "MANAGE_TEAM",
        "MANAGE_DEVICES",
        "MANAGE_BUSINESS",
    ],
    "ADMIN": [
        "ACCEPT_PAYMENTS",
        "VIEW_ALL_TRANSACTIONS",
        "ISSUE_REFUNDS",
        "MANAGE_PAYMENT_LINKS",
        "VIEW_REPORTS",
        "VIEW_SETTLEMENTS",
        "RECONCILE",
        "MANAGE_BRANCHES",
        "MANAGE_TEAM",
        "MANAGE_DEVICES",
    ],
    "BRANCH_MANAGER": [
        "ACCEPT_PAYMENTS",
        "VIEW_BRANCH_TRANSACTIONS",
        "ISSUE_REFUNDS",
        "MANAGE_PAYMENT_LINKS",
        "VIEW_REPORTS",
        "MANAGE_DEVICES",
    ],
    "CASHIER": ["ACCEPT_PAYMENTS", "VIEW_OWN_TRANSACTIONS"],
    # Finance Officer.
    "ACCOUNTANT": ["VIEW_ALL_TRANSACTIONS", "VIEW_REPORTS", "VIEW_SETTLEMENTS", "RECONCILE"],
}

# Roles that work across the whole business rather than assigned branches.
BUSINESS_WIDE_ROLES = {"OWNER", "ADMIN", "ACCOUNTANT"}

# Templates offered when creating a custom role (Auditor is read-only finance).
ROLE_TEMPLATES = {
    "AUDITOR": {"name": "Auditor", "baseRole": "ACCOUNTANT", "permissions": ["VIEW_ALL_TRANSACTIONS", "VIEW_REPORTS", "VIEW_SETTLEMENTS"]},
    "FINANCE_OFFICER": {"name": "Finance officer", "baseRole": "ACCOUNTANT", "permissions": ROLE_PERMISSIONS["ACCOUNTANT"]},
}

# Only the owner may hold these: they change who gets paid and what the business is.
OWNER_ONLY = {"MANAGE_SETTLEMENT_ACCOUNTS", "MANAGE_BUSINESS"}
