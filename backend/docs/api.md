# API

Base path `/api/v1`, JSON, no trailing slashes. Swagger UI at `/api/docs/`, OpenAPI at `/api/schema/`.

The field-level contract is the app's Zod schemas (`../src/api/schemas`). The backend is checked against
them by `src/api/__tests__/backendContract.test.ts`, which drives every main flow through the app's own
`ApiClient`. Responses are camelCase; extra fields are allowed (the app ignores them).

## Conventions

- **Auth.** `Authorization: Bearer <access token>` (JWT, 15 min; 10 min for operators). Refresh with
  `POST /auth/refresh {refreshToken}`: every refresh rotates the token, and reuse of a spent token
  ends the session. Expired access tokens return `401 SESSION_EXPIRED`.
- **Errors.** `{"error": {"code", "message"?, "details"?}}`. Validation errors are `422 VALIDATION`
  with `details.fields`. Objects of another merchant return `404`.
- **Money.** Decimal strings (`"1500.00"`); JSON numbers are refused for amounts.
- **Idempotency.** `Idempotency-Key` is required on creating payments, refunds and payment links. The
  same key with the same body returns the original; a different body returns `409 CONFLICT`.
- **Pagination.** `{"items": [...], "nextCursor": string|null}`.
- **Rate limits.** Per user/IP, stricter for OTP and admin sign-in, separate for provider callbacks.
- **Request ids.** Every response carries `X-Request-ID`; logs carry the same id.

## Merchant app endpoints

| Area | Endpoints |
| --- | --- |
| `activity` | `GET /activity` |
| `auth` | `POST /auth/login`<br>`POST /auth/logout`<br>`POST /auth/recovery`<br>`POST /auth/refresh`<br>`POST /auth/register`<br>`POST /auth/verify-phone` |
| `branches` | `GET /branches`<br>`GET /branches/{bid}`<br>`GET /branches/{bid}/qr`<br>`POST /branches`<br>`PUT /branches/{bid}` |
| `callbacks` | `POST /callbacks/mpesa/c2b/{config_id}/{token}/{kind}`<br>`POST /callbacks/mpesa/stk/{pid}/{token}` |
| `capabilities` | `GET /capabilities` |
| `dashboard` | `GET /dashboard` |
| `devices` | `GET /devices`<br>`PATCH /devices/{did}`<br>`POST /devices/{did}/softpos` |
| `disputes` | `GET /disputes`<br>`GET /disputes/{did}`<br>`POST /disputes/{did}/evidence` |
| `employees` | `GET /employees`<br>`GET /employees/{eid}`<br>`PATCH /employees/{eid}`<br>`POST /employees`<br>`POST /employees/{eid}/revoke-sessions` |
| `me` | `GET /me`<br>`GET /me/notification-settings`<br>`PATCH /me/notification-settings`<br>`PUT /me/active-branch` |
| `merchant` | `GET /merchant`<br>`GET /merchant/kyb`<br>`PATCH /merchant`<br>`POST /merchant`<br>`POST /merchant/kyb/documents`<br>`POST /merchant/kyb/requests/{rid}`<br>`POST /merchant/kyb/submit` |
| `notifications` | `GET /notifications`<br>`POST /notifications/read-all`<br>`POST /notifications/{nid}/read` |
| `payment-links` | `GET /payment-links`<br>`GET /payment-links/{lid}`<br>`POST /payment-links`<br>`POST /payment-links/{lid}/cancel` |
| `payments` | `GET /payments`<br>`GET /payments/{pid}`<br>`GET /payments/{pid}/receipt`<br>`POST /payments`<br>`POST /payments/{pid}/cancel`<br>`POST /payments/{pid}/refunds`<br>`POST /payments/{pid}/requery`<br>`POST /payments/{pid}/softpos-result` |
| `public` | `GET /public/links/{slug}`<br>`POST /public/links/{slug}/pay` |
| `receipts` | `GET /receipts/{rid}`<br>`GET /receipts/{rid}/pdf`<br>`POST /receipts/{rid}/share` |
| `reconciliation` | `GET /reconciliation/exceptions`<br>`GET /reconciliation/exceptions/{xid}`<br>`GET /reconciliation/summary`<br>`POST /reconciliation/exceptions/{xid}/actions` |
| `reports` | `GET /reports/sales`<br>`GET /reports/transactions.csv` |
| `roles` | `GET /roles`<br>`POST /roles` |
| `sales` | `GET /sales`<br>`GET /sales/{sid}`<br>`POST /sales`<br>`POST /sales/{sid}/cancel` |
| `settlement-accounts` | `GET /settlement-accounts`<br>`POST /settlement-accounts`<br>`POST /settlement-accounts/{aid}/primary` |
| `settlements` | `GET /settlements`<br>`GET /settlements/summary`<br>`GET /settlements/{sid}` |

`/callbacks/*` are for providers only (validated per payment or per configuration, never by user
token). `/public/links/*` serve the customer-facing payment link page.

## Operator (admin) endpoints

Password + TOTP sign-in, short sessions, least-privilege roles (`SUPERADMIN, COMPLIANCE, OPERATIONS,
FINANCE, SECURITY, SUPPORT`). Every write is audited. Merchant tokens are refused here and operator
tokens are refused on merchant endpoints.

| Area | Endpoints |
| --- | --- |
| `admin/audit-logs` | `GET /admin/audit-logs` |
| `admin/auth` | `POST /admin/auth/login`<br>`POST /admin/auth/logout`<br>`POST /admin/auth/mfa` |
| `admin/dashboard` | `GET /admin/dashboard` |
| `admin/disputes` | `GET /admin/disputes`<br>`POST /admin/disputes`<br>`POST /admin/disputes/{did}/actions` |
| `admin/fee-rules` | `GET /admin/fee-rules`<br>`POST /admin/fee-rules`<br>`POST /admin/fee-rules/{fid}/retire` |
| `admin/fraud-alerts` | `GET /admin/fraud-alerts`<br>`POST /admin/fraud-alerts/{fid}/close` |
| `admin/incidents` | `GET /admin/incidents`<br>`PATCH /admin/incidents/{iid}`<br>`POST /admin/incidents` |
| `admin/ledger` | `GET /admin/ledger/trial-balance`<br>`POST /admin/ledger/journals/{jid}/reverse` |
| `admin/merchants` | `GET /admin/merchants`<br>`GET /admin/merchants/{mid}`<br>`GET /admin/merchants/{mid}/provider-configs`<br>`PATCH /admin/merchants/{mid}/limits`<br>`POST /admin/merchants/{mid}/beneficial-owners`<br>`POST /admin/merchants/{mid}/documents/{doc_type}/review`<br>`POST /admin/merchants/{mid}/kyb-requests`<br>`POST /admin/merchants/{mid}/provider-configs`<br>`POST /admin/merchants/{mid}/revoke-sessions`<br>`POST /admin/merchants/{mid}/screenings`<br>`POST /admin/merchants/{mid}/status` |
| `admin/payments` | `GET /admin/payments`<br>`GET /admin/payments/{pid}`<br>`POST /admin/payments/{pid}/requery` |
| `admin/provider-configs` | `POST /admin/provider-configs/{cid}/activate`<br>`POST /admin/provider-configs/{cid}/register-c2b` |
| `admin/providers` | `GET /admin/providers`<br>`PATCH /admin/providers/{prov}` |
| `admin/providers-health` | `GET /admin/providers-health` |
| `admin/reconciliation` | `GET /admin/reconciliation/exceptions`<br>`POST /admin/reconciliation/exceptions/{xid}/actions`<br>`POST /admin/reconciliation/imports`<br>`POST /admin/reconciliation/run` |
| `admin/refunds` | `POST /admin/refunds/{rid}/complete`<br>`POST /admin/refunds/{rid}/fail` |
| `admin/reports` | `GET /admin/reports/regulatory` |
| `admin/settlement-accounts` | `POST /admin/settlement-accounts/{aid}/verify` |
| `admin/settlements` | `POST /admin/settlements/build`<br>`POST /admin/settlements/{sid}/status` |
| `admin/users` | `GET /admin/users`<br>`POST /admin/users` |
