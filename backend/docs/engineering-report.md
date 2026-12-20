# Engineering report — WELIPA Business backend

Scope: WELIPA Business only. No consumer backend, wallet, personal bank or mobile-money aggregation,
person-to-person transfers or personal finance were built, and WELIPA never holds merchant funds.

## 1. What was found first (phase 0)

The app already defined the API contract: `src/api/client.ts` (every call), `src/api/createClient.ts`
(paths, `Idempotency-Key`, one token refresh, Zod validation) and `src/api/schemas/*`, with a mock
Payment Engine enforcing the business rules. The backend implements that contract unchanged:
`/api/v1`, no trailing slashes, camelCase, decimal-string money, `{error:{code,message,details}}`,
`{items,nextCursor}` pages and the app's status vocabulary. No frontend screen was changed; the only app
changes are a contract test, ignore rules for `backend/`, and doc comments.

## 2. Implemented and tested

**119 backend tests** on real PostgreSQL 16 (constraints and triggers are exercised, not mocked), plus
an end-to-end contract test that drives the backend through the app's own `ApiClient` and Zod schemas.

| Area | Implemented | Tests |
| --- | --- | --- |
| Auth | Phone + OTP (hashed, attempt-limited), device-bound sessions, 15-min JWT, rotating refresh tokens with reuse detection, logout, recovery | 14 |
| Merchants and KYB | Eight-status lifecycle with transition table and history, KYB per country/category, document review, beneficial owners, sanctions hooks, restriction, live collection blocked until approved | 8 |
| Team | Owner/Admin/Branch Manager/Cashier/Finance Officer, custom roles (narrow only), invitations, suspension revokes sessions, devices, activity | 10 |
| M-Pesa (Daraja) | OAuth, STK Push (PayBill/Till), STK query, callbacks, C2B, Transaction Status, per-merchant encrypted config | 26 |
| Cards (SoftPOS) | Session, opaque SDK result verification, decline, cancel, expiry, timeout → unknown → query, replay protection; Lipa adapter pending | 13 |
| Finance | Fee snapshot, double-entry ledger with DB-enforced balance and immutability, reversal, refunds (partial/full, idempotent), settlements (paid ≠ settled), reconciliation import/matching/append-only actions, receipts and PDF, dashboard | 22 |
| Security | Cross-merchant isolation, cashier limits, admin MFA and least privilege, write-only credentials, fail-closed production settings, no PIN/card fields anywhere | 26 |

The test matrix asked for is covered:

- **Card.** Init, session, incompatible device, success, decline, cancel, timeout, unknown, reconciliation.
- **M-Pesa.** Auth, STK request format, valid and invalid phones, success callback, cancellation, insufficient funds, missing callback, duplicate callback, status query.
- **Extra M-Pesa cases.** Amount mismatch, forged callback, timeout with no second push, idempotency replay and conflict.
- **Finance.** Ledger balancing, fees, duplicates, refunds, settlement, reconciliation.
- **Security.** Cross-merchant access, unauthorised cashier, escalation, invalid callbacks, credential leakage.

No real money and no real customer data were used.

Also delivered:

- Sales distinct from payments, plus POS receipts.
- Disputes, risk limits and fraud alerts.
- In-app notifications, sent only after verification.
- Reports and CSV export.
- An MFA-protected operator API with audit logs for KYB, payments, refunds, ledger, reconciliation, settlements, fees, providers, incidents and regulatory CSV.
- Celery jobs.
- Docker image and Compose stack.
- GitHub Actions CI.
- OpenAPI/Swagger.
- `create_admin` and `seed_demo` commands.

### Defects found and fixed while testing

- Failed OTP attempts, failed operator MFA attempts and refresh-token reuse revocation were rolled back
  by the error raised right after them (unlimited guessing; a stolen token's session survived).
  They now commit before the error.
- OTP throttling grouped every code check from one IP into a single bucket. It is now per challenge.
- A throttle rate format (`5/10min`) crashed sign-in outside tests.
- Row locks across nullable joins were rejected by PostgreSQL.
- The Celery worker could not start from a clean install (missing `packaging`).
- The app's demo SoftPOS SDK reused one token per demo card, which the backend correctly refused as a replay on the second payment; each demo tap now carries a nonce.

All of these are covered by tests or were verified by running the container roles.

## 3. Integrations: operational vs awaiting access

| Integration | State | Blocker |
| --- | --- | --- |
| Safaricom Daraja (STK Push, query, C2B, callbacks, Transaction Status) | **Built; tested against mocked Daraja responses.** Not yet run against Safaricom's sandbox. | Sandbox test credentials and network access to `sandbox.safaricom.co.ke`, then each merchant's go-live credentials, entered and activated by an operator. Dynamic QR later; B2C, B2B and reversal are out of scope. |
| Lipa Payments SoftPOS | **Awaiting access.** Adapter interface only; every call raises `IntegrationPending`. | The documentation site was unreachable while building, so no endpoint was guessed. Needs the API documentation, partner and sandbox access, and confirmation of Kenyan acquiring and settlement. |
| Visa / Mastercard | Card networks reached through the acquirer | Depends on Lipa (or another acquirer). |
| Airtel Money KE, T-Kash | Not built (registry records only; Airtel is simulated in development) | API access and contracts. |
| Tanzania, Uganda, Rwanda providers | Not built; markets off | Launch decision, licences, contracts. |
| SMS (OTP and notifications) | Not built; production refuses to sign in rather than fall back | Choose and integrate an SMS gateway. |
| Sanctions screening | Hooks and admin recording only | Screening provider. |

The simulated providers work end to end in development and tests. They are always `DEMO-` marked and
are impossible in production.

## 4. Remaining before launch

1. **Regulatory.**
   - Confirm WELIPA's licensing position with the Central Bank of Kenya for collecting on behalf of merchants.
   - Register with the ODPC under the Data Protection Act.
   - Obtain written provider agreements.
2. **Integrations.**
   - Validate Daraja against Safaricom's sandbox, then go live per merchant.
   - Obtain Lipa documentation and access, then implement and certify the SoftPOS adapter and app SDK.
   - Integrate an SMS gateway.
   - Integrate a sanctions screening provider.
3. **Commercial.**
   - Replace the placeholder fee rules (they are flagged `placeholder`).
   - Confirm the settlement schedules and statement formats for each provider.
4. **App.**
   - Switch KYB upload to multipart.
   - Add certificate pinning.
   - Build the production app with `EXPO_PUBLIC_API_MODE=http`.
5. **Operations.**
   - Provision managed PostgreSQL (encrypted, with PITR) and Redis, behind HTTPS.
   - Load secrets from a secret manager.
   - Configure Sentry and log shipping.
   - Run a backup restore drill.
   - Commission a penetration test.
   - Create least-privilege operator accounts.
6. **Docs.** Write per-endpoint OpenAPI request and response schemas. Today the field contract is the app's Zod schemas plus the contract test; Swagger lists every route.

## 5. How to verify

```bash
cd backend && pytest -q
```

```bash
WELIPA_BACKEND_URL=http://127.0.0.1:8000 npx jest backendContract
```

```bash
npm run check
```
