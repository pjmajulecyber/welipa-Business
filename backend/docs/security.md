# Security controls

| Requirement | How it is met | Verified by |
| --- | --- | --- |
| TLS | Production requires HTTPS (`SECURE_SSL_REDIRECT`, HSTS, secure cookies, HTTPS `PUBLIC_BASE_URL`); DB connections `sslmode=require` | `test_prod_settings_fail_closed`, `check --deploy` in CI |
| Secure authentication | Phone + one-time code (hashed, 5 attempts, 5-minute expiry, throttled); production requires SMS delivery | `test_auth.py` |
| Short-lived access tokens | JWT HS256 with its own key: 15 min (operators 10 min), bound to a server-side session | `test_expired_access_token_says_session_expired` |
| Refresh-token rotation | Opaque token, stored hashed, rotated on every use; reuse revokes the whole session | `test_refresh_rotates_and_reuse_revokes_session` |
| MFA for administration | Operator sign-in = password + TOTP; attempts limited and audited; operator and merchant tokens are not interchangeable | `test_admin_login_needs_password_and_totp`, `test_merchant_tokens_cannot_use_admin_api` |
| Role-based access | Permission checked on every endpoint; custom roles only narrow; no self-escalation; owner-only actions | `test_team.py`, `test_security.py` |
| Merchant isolation | Every query scoped by merchant (and branch for branch staff); foreign objects are 404; idempotency keys scoped per merchant | `test_cross_merchant_*` |
| Encryption at rest | Provider credentials, settlement account numbers, beneficial-owner IDs and MFA secrets are Fernet-encrypted fields; the database volume must also be encrypted (managed Postgres) | `test_credentials_are_encrypted_and_never_returned` |
| Managed secrets | All secrets from the environment; production refuses to start without them; nothing secret in the app or `EXPO_PUBLIC_*` | `test_prod_settings_fail_closed` |
| Rate limiting | Per user/IP, OTP and admin sign-in (per phone or challenge + IP), provider callbacks | `test_configured_throttle_rates_parse` |
| Audit logs | Append-only `AuditLog` (DB trigger) for sign-ins, team, KYB, payments, refunds, settlements, provider and admin actions; secret-looking keys redacted | `test_admin_kyb_review_and_approval_flow_is_audited` |
| Callback validation | Per-payment secret URL token (hash stored), matching provider request id, optional IP allow-list, dedupe, success verified by status query | `test_invalid_callback_token_rejected_and_nothing_changes`, `test_duplicate_callback_counted_once` |
| Fraud monitoring | Limits, daily caps, phone velocity, fraud alerts for operators, sanctions screening hooks (required for approval in production) | `apps/risk`, admin fraud-alert endpoints |
| Backup and recovery | Managed PITR plus encrypted off-site `pg_dump` (`scripts/backup.sh`), restore drill in the runbook | [deployment.md](deployment.md) |

## Data that is never handled

- **No PINs** (M-Pesa or card), card numbers, CVV or banking passwords: no field exists for them (a
  test scans every model), card data stays inside the certified SoftPOS SDK, and the backend sees only
  the SDK's opaque token, which is hashed for deduplication and never stored in clear.
- Provider secrets never appear in responses, logs or audit entries (masked `••••1234`).
- Customer phone numbers are stored with a keyed hash for velocity checks and shown masked.

## Production fails closed

- Simulated providers are forced off; provider-sandbox credentials are refused; `DEMO-` data can't be
  produced.
- Live collection needs an approved merchant, an approved `LIVE` provider, a live market and the
  merchant's own active configuration; otherwise the method reports why it is unavailable.
- OTP must go by SMS; with no gateway integrated, sign-in returns 503 rather than falling back.
- Missing secrets, non-HTTPS callback URL or non-SMS OTP stop the process at start-up.

## Database integrity

Constraints: `SUCCESSFUL` requires `verified`; unique provider reference per provider; refunds and fees
within the amount; one primary settlement account, which must be verified; `SETTLED` requires a
payout reference. Triggers: ledger journals balance, single currency, ledger/audit/payment events/
merchant status events/reconciliation audit are append-only.
