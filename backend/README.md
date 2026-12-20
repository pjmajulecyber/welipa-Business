# WELIPA Business API

The backend for the WELIPA Business merchant app (`../`): merchants accept mobile money, Tap to Pay
cards (through a certified SoftPOS partner), QR and payment links, then track transactions,
settlements and reconciliation across branches and staff. Kenya pilot first (KES, Africa/Nairobi).

**Scope: WELIPA Business only.** There is no consumer backend, wallet, personal bank aggregation,
person-to-person transfer or personal finance feature here, and WELIPA does not hold merchant funds:
the ledger records what providers owe and pay out, it is not a wallet.

> **Status.** Everything is built and tested against simulated providers and a mocked Safaricom
> sandbox. **No live payment can run yet**: Safaricom Daraja needs each merchant's credentials and
> go-live approval, Lipa Payments SoftPOS needs documentation and partner access, and production
> needs an SMS gateway. Production fails closed until they exist. See
> [docs/engineering-report.md](docs/engineering-report.md).

## Stack

Python 3.13 · Django 5.2 LTS · Django REST Framework · PostgreSQL 16 · Redis · Celery (worker + beat)
· drf-spectacular (OpenAPI) · gunicorn · Docker · GitHub Actions · Sentry · JSON structured logs.
A modular monolith: one deployable, one database, clear app boundaries.

## Run it locally

With Docker:

```bash
docker compose up --build
```

```bash
docker compose run --rm web python manage.py seed_demo
```

Without Docker (PostgreSQL and Redis running locally; see `.env.example`):

```bash
python -m venv .venv && . .venv/bin/activate
```

```bash
pip install -r requirements/dev.txt
```

```bash
DJANGO_SETTINGS_MODULE=config.settings.dev python manage.py migrate
```

```bash
DJANGO_SETTINGS_MODULE=config.settings.dev python manage.py runserver
```

- API: `http://localhost:8000/api/v1/` · Swagger UI: `/api/docs/` · OpenAPI: `/api/schema/` · health: `/healthz`
- Development sign-in: any Kenyan number, OTP **123456**. `seed_demo` creates an approved demo merchant.
- Operators: `python manage.py create_admin +254700000001 --roles SUPERADMIN` prints a TOTP secret once.

### Point the app at it

```bash
EXPO_PUBLIC_API_MODE=http EXPO_PUBLIC_API_URL=http://localhost:8000 npm start
```

The contract check drives this API through the app's own `ApiClient` and Zod schemas:

```bash
WELIPA_BACKEND_URL=http://127.0.0.1:8000 npx jest backendContract
```

## Commands

```bash
pytest -q                     # 119 tests (needs PostgreSQL: triggers and constraints are tested for real)
```

```bash
ruff check . && ruff format --check .
```

## Layout

```
config/            settings (base, dev, test, prod), urls, celery
common/            errors, money (Decimal), crypto (field encryption, hashing), phone, TOTP,
                   JSON logging + request ids, throttling, API helpers, PDF, SQL triggers
apps/
  accounts/        phone + OTP sign-in, devices, sessions, rotating refresh tokens
  merchants/       merchant lifecycle, KYB documents, beneficial owners, branches
  team/            employees, roles (incl. custom roles), permissions, devices, activity
  markets/         countries, currencies, KYB requirements, reference data
  providers/       provider registry, per-merchant provider configs, capability resolution
  payments/        payment engine, callbacks, idempotency, refunds, links, QR
  sales/           sales (distinct from payments), POS receipts, PDF, sharing
  fees/            versioned fee rules, quotes snapshotted on each payment
  ledger/          immutable double-entry ledger (DB-enforced balance and append-only)
  settlements/     settlement accounts, expected payouts, settlement status
  reconciliation/  statement imports, matching, exceptions, append-only audit
  disputes/        chargebacks/disputes, evidence, notes
  risk/            limits, velocity, sanctions screening hooks, fraud alerts
  notifications/   in-app notifications, outbound SMS (fails closed without a gateway)
  reports/         dashboard, sales report, CSV export
  audit/           append-only audit log
  administration/  operator API (password + TOTP MFA, least-privilege roles)
integrations/
  base/            adapter interfaces and result types
  daraja/          Safaricom Daraja: OAuth, STK Push, STK query, C2B, Transaction Status
  lipa/            Lipa Payments SoftPOS: integration pending (raises, never pretends)
  sandbox/         simulated providers for development and tests (never in production)
```

## Docs

- [Architecture and payment lifecycle](docs/architecture.md)
- [API conventions and endpoints](docs/api.md)
- [Provider integrations and their status](docs/providers.md)
- [Security controls](docs/security.md)
- [Deployment and operations](docs/deployment.md)
- [Engineering report](docs/engineering-report.md)
