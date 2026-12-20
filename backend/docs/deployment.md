# Deployment and operations

One image (`Dockerfile`) runs every role through `scripts/entrypoint.sh`: `web` (gunicorn), `worker`
(Celery), `beat` (Celery beat, exactly one instance), `migrate` (release step).

## Environments

| | Settings | Providers | OTP | Notes |
| --- | --- | --- | --- | --- |
| development | `config.settings.dev` | Simulated | `fixed` (123456) | KYB auto-approval after `DEV_AUTO_APPROVE_KYB_SECONDS` |
| test / CI | `config.settings.test` | Simulated + mocked Daraja | `fixed` | Real PostgreSQL (triggers are tested) |
| staging | `config.settings.prod`, `WELIPA_ENV=staging` | Provider sandboxes; simulation only with explicit opt-in | `sms` | Same hardening as production |
| production | `config.settings.prod`, `WELIPA_ENV=production` | Live only, when approved | `sms` | Simulation impossible; fails closed |

All variables are documented in `.env.example`. Secrets (`DJANGO_SECRET_KEY`, `JWT_SIGNING_KEY`,
`FIELD_ENCRYPTION_KEY`, `DATABASE_URL`, `SENTRY_DSN`) come from the platform's secret manager.
Merchant provider credentials are not environment variables: operators enter them per merchant
through the admin API, and they are stored encrypted.

## Release

1. CI (`.github/workflows/ci.yml`) passes: ruff, missing-migration check, `check --deploy`, 119 backend
   tests on PostgreSQL 16, image build, and the app's typecheck/lint/tests.
2. Build and push the image; run `entrypoint.sh migrate` once as a release job (migrations include the
   integrity triggers and reference data).
3. Roll out `web` and `worker`; keep a single `beat`.
4. Smoke test `/healthz` and an operator sign-in.

Bootstrap the first operator with `python manage.py create_admin <phone> --roles SUPERADMIN` from a
one-off job; store the printed TOTP secret in an authenticator app only.

## Platform requirements

- HTTPS termination in front of gunicorn (set `FORWARDED_ALLOW_IPS` to the proxy); `PUBLIC_BASE_URL`
  must be the public HTTPS origin Safaricom calls back to.
- Managed PostgreSQL 16 with encryption at rest, TLS, point-in-time recovery; managed Redis (TLS).
- Logs: JSON lines on stdout with `request_id`; ship to the log platform. Sentry via `SENTRY_DSN`
  (no PII sent).
- Monitoring: `/healthz`, Celery queue depth, unresolved payments and open exceptions
  (`/admin/dashboard`), provider callback freshness (`/admin/providers-health`).

## Backups and recovery

- Primary: the managed database's PITR (keep ≥ 30 days).
- Secondary: `scripts/backup.sh` writes an `age`-encrypted `pg_dump` off-site daily.
- Restore drill quarterly into an isolated database; verify the ledger trial balance
  (`/admin/ledger/trial-balance`) and row counts after restore.
- Field-encryption key: back it up separately from database backups; data is unreadable without it.

## Go-live checklist

- [ ] Regulatory position confirmed (payment service/aggregator status with the Central Bank of Kenya, data protection registration with the ODPC).
- [ ] SMS gateway integrated (`apps/notifications/sms.py`) and `OTP_DELIVERY=sms`.
- [ ] Daraja adapter run against Safaricom's sandbox with real test credentials, then each merchant's go-live credentials activated through the admin API.
- [ ] Lipa Payments documentation, partner access and Kenyan acquiring/settlement confirmed; adapter implemented and certified; SDK in the app.
- [ ] Commercial fee rules replace the seeded placeholders (marked `placeholder`).
- [ ] Sanctions screening provider connected (approval requires a clear screening in production).
- [ ] Penetration test and review of the admin surface; operator accounts with least-privilege roles.
- [ ] `markets.Country.live_payments` and the provider `LIVE` flags set by a super-administrator with evidence.
