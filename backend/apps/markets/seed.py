"""
Reference data: markets, KYB requirements, the provider registry and placeholder fees.

Statuses are honest: nothing is LIVE or production-approved. Fees are placeholders (the same
rates as the app's demo) until commercial agreements are signed.
"""

from decimal import Decimal


def seed_reference_data(apps=None):
    def model(app_label, name):
        if apps is not None:
            return apps.get_model(app_label, name)
        from django.apps import apps as live

        return live.get_model(app_label, name)

    Currency = model("markets", "Currency")
    Country = model("markets", "Country")
    KybRequirement = model("markets", "KybRequirement")
    Provider = model("providers", "Provider")
    FeeRule = model("fees", "FeeRule")

    for code, name in [("KES", "Kenyan shilling"), ("TZS", "Tanzanian shilling"), ("UGX", "Ugandan shilling"), ("RWF", "Rwandan franc")]:
        Currency.objects.update_or_create(code=code, defaults={"name": name, "exponent": 0 if code in ("UGX", "RWF") else 2})

    countries = [
        # code, name, currency, tz, dial, qr, launch, enabled, min, max, daily
        ("KE", "Kenya", "KES", "Africa/Nairobi", "+254", "KE_QR", "PILOT", True, "10", "250000", "1000000"),
        ("TZ", "Tanzania", "TZS", "Africa/Dar_es_Salaam", "+255", "TANQR", "PLANNED", False, "500", "5000000", "20000000"),
        ("UG", "Uganda", "UGX", "Africa/Kampala", "+256", "WELIPA", "PLANNED", False, "500", "5000000", "20000000"),
        ("RW", "Rwanda", "RWF", "Africa/Kigali", "+250", "WELIPA", "PLANNED", False, "100", "2000000", "10000000"),
    ]
    for code, name, cur, tz, dial, qr, launch, enabled, mn, mx, daily in countries:
        Country.objects.update_or_create(
            code=code,
            defaults=dict(
                name=name,
                currency_id=cur,
                time_zone=tz,
                dial_code=dial,
                qr_scheme=qr,
                launch=launch,
                enabled=enabled,
                live_payments=False,
                min_amount=Decimal(mn),
                max_amount=Decimal(mx),
                daily_limit=Decimal(daily),
            ),
        )

    docs = ["CERTIFICATE_OF_INCORPORATION", "BUSINESS_PERMIT", "TAX_CERTIFICATE", "OWNER_ID", "PROOF_OF_ADDRESS"]
    for country in ("KE", "TZ"):
        for d in docs:
            KybRequirement.objects.update_or_create(country_id=country, category="", document_type=d, defaults={"required": True})

    P = "PLANNED"
    PEND = "INTEGRATION_PENDING"
    SBX = "SANDBOX"
    providers = [
        # id, country, name, display, category, status, methods, integration, caps, note, simulatable, priority
        (
            "lipa-ke",
            "KE",
            "Lipa Payments",
            "Visa · Mastercard (Lipa)",
            "CARD_ACQUIRER",
            PEND,
            ["CARD_SOFTPOS"],
            "LIPA_SOFTPOS",
            {"softpos": True, "refunds": None},
            "Awaiting Lipa SoftPOS documentation, credentials, Kenyan acquiring and certification.",
            True,
            1,
        ),
        (
            "visa",
            "KE",
            "Visa",
            "",
            "CARD_SCHEME",
            "PLANNED",
            [],
            "NONE",
            {},
            "Card network accepted through an acquirer; not an integration.",
            False,
            50,
        ),
        (
            "mastercard",
            "KE",
            "Mastercard",
            "",
            "CARD_SCHEME",
            "PLANNED",
            [],
            "NONE",
            {},
            "Card network accepted through an acquirer; not an integration.",
            False,
            51,
        ),
        (
            "mpesa-ke",
            "KE",
            "Safaricom M-Pesa",
            "M-Pesa",
            "MOBILE_MONEY",
            SBX,
            ["MOBILE_MONEY", "PAYMENT_LINK"],
            "DARAJA",
            {"stk_push": True, "stk_query": True, "c2b": True, "transaction_status": True, "dynamic_qr": False, "refunds": False},
            "Daraja adapter built and tested against recorded responses. Live use needs each merchant's own Daraja go-live credentials.",
            True,
            2,
        ),
        (
            "airtel-ke",
            "KE",
            "Airtel Money Kenya",
            "Airtel Money",
            "MOBILE_MONEY",
            PEND,
            ["MOBILE_MONEY", "PAYMENT_LINK"],
            "NONE",
            {},
            "Airtel Money API access not obtained yet.",
            True,
            3,
        ),
        (
            "tkash-ke",
            "KE",
            "Telkom T-Kash",
            "T-Kash",
            "MOBILE_MONEY",
            P,
            ["MOBILE_MONEY"],
            "NONE",
            {},
            "Integration not available yet",
            False,
            4,
        ),
        (
            "mpesa-tz",
            "TZ",
            "Vodacom M-Pesa Tanzania",
            "M-Pesa",
            "MOBILE_MONEY",
            P,
            ["MOBILE_MONEY"],
            "NONE",
            {},
            "Tanzania not launched.",
            False,
            10,
        ),
        (
            "airtel-tz",
            "TZ",
            "Airtel Money Tanzania",
            "Airtel Money",
            "MOBILE_MONEY",
            P,
            ["MOBILE_MONEY"],
            "NONE",
            {},
            "Tanzania not launched.",
            False,
            11,
        ),
        (
            "mixx-tz",
            "TZ",
            "Mixx by Yas",
            "Mixx by Yas",
            "MOBILE_MONEY",
            P,
            ["MOBILE_MONEY"],
            "NONE",
            {},
            "Tanzania not launched.",
            False,
            12,
        ),
        ("halopesa-tz", "TZ", "HaloPesa", "HaloPesa", "MOBILE_MONEY", P, ["MOBILE_MONEY"], "NONE", {}, "Tanzania not launched.", False, 13),
        ("crdb-tz", "TZ", "CRDB Bank", "CRDB", "BANK", P, [], "NONE", {}, "Settlement bank candidate; not integrated.", False, 20),
        ("nmb-tz", "TZ", "NMB Bank", "NMB", "BANK", P, [], "NONE", {}, "Settlement bank candidate; not integrated.", False, 21),
        (
            "mtn-momo-ug",
            "UG",
            "MTN MoMo Uganda",
            "MTN MoMo",
            "MOBILE_MONEY",
            P,
            ["MOBILE_MONEY"],
            "NONE",
            {},
            "Uganda not launched.",
            False,
            30,
        ),
        (
            "mtn-momo-rw",
            "RW",
            "MTN MoMo Rwanda",
            "MTN MoMo",
            "MOBILE_MONEY",
            P,
            ["MOBILE_MONEY"],
            "NONE",
            {},
            "Rwanda not launched.",
            False,
            40,
        ),
    ]
    for pid, country, name, display, cat, status, methods, integ, caps, note, sim, prio in providers:
        cur = {"KE": "KES", "TZ": "TZS", "UG": "UGX", "RW": "RWF"}[country]
        Provider.objects.update_or_create(
            id=pid,
            defaults=dict(
                country_id=country,
                name=name,
                display_name=display,
                category=cat,
                status=status,
                currencies=[cur],
                methods=methods,
                integration=integ,
                capabilities=caps,
                production_approved=False,
                approval_note=note,
                simulatable=sim,
                priority=prio,
            ),
        )
    # The demo QR (development only) is served by the simulated M-Pesa provider.
    Provider.objects.filter(id="mpesa-ke").update(methods=["MOBILE_MONEY", "PAYMENT_LINK", "QR"])

    placeholder_rates = {"MOBILE_MONEY": "0.0055", "QR": "0.0055", "PAYMENT_LINK": "0.015", "CARD_SOFTPOS": "0.029"}
    for method, rate in placeholder_rates.items():
        FeeRule.objects.get_or_create(
            name=f"Kenya {method.replace('_', ' ').title()} merchant rate (placeholder)",
            defaults=dict(
                party="WELIPA",
                kind="PERCENT",
                rate=Decimal(rate),
                country_id="KE",
                currency="KES",
                method=method,
                placeholder=True,
            ),
        )
