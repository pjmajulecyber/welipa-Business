# Welipa Business

The merchant app of Welipa: one place for a business to **accept payments, track transactions and
manage collections across branches and staff**. Kenya pilot first (KES · Africa/Nairobi · +254),
with Tanzania prepared but switched off.

| Accept | Track | Manage money |
| --- | --- | --- |
| Mobile money (M-Pesa, Airtel Money, T-Kash) via STK prompt | Transactions with filters, search and CSV export | Settlements and settlement accounts |
| Tap to Pay (Visa/Mastercard) through a certified SoftPOS SDK | Transaction detail, timeline, receipts, refunds | Append-only reconciliation with audit trail |
| Dynamic QR per payment and a printable counter QR | Dashboard: today, week, month, by method, by branch | Reports by branch, cashier, method, provider (CSV/PDF) |
| Payment links shared on WhatsApp/SMS | Notifications (sent only after verification) | Branches, team roles, devices, KYB verification |

> **Status: app + backend, no live money yet.** The app runs against a mock Payment Engine
> (`src/api/mock`, default) or the Django backend in [`backend/`](backend/README.md)
> (`EXPO_PUBLIC_API_MODE=http`). The backend is built and tested against simulated providers and a
> mocked Safaricom sandbox; live payments need merchant Daraja credentials, Lipa SoftPOS access and an
> SMS gateway, and production refuses to run them until those exist. See
> [backend/docs/engineering-report.md](backend/docs/engineering-report.md).

## Why this repository started from the consumer app

This repository was empty apart from this README. The existing Welipa code is the consumer app
(`pjmajulecyber/welipa`), so Welipa Business is built **on that foundation rather than from a new
template**: the same design tokens and components, the same `ApiClient` + Zod + TanStack Query
pattern, the same sign-in/OTP/passcode/biometrics flow and the same safety rules. New merchant
features were added around it; nothing from the shared foundation was redesigned.

## Run it

```bash
npm install
npm start          # Expo dev server; press w for web, or scan with Expo Go
npm run preview    # static web build served on http://localhost:8081
npm run check      # typecheck + lint + tests
```

### Demo sign-in (mock mode only)

- Tap **"Skip sign-in as demo owner (Wanjiru)"** on the welcome screen (development builds), or
- sign in with **+254 712 345 678**, OTP **123456**, then choose any 6-digit passcode.

Developer tools (Profile → Developer tools, dev + mock builds only) let you:

- **Act as** any team member (owner, admin, branch managers, cashiers, accountant) to see role-based access.
- Switch **payment scenarios**: success, customer declines, insufficient funds, slow confirmation
  (pending → verified by status query), duplicate callback, provider down, card declined,
  business restricted, offline, session expired.
- Reset to the seeded demo business (*Savanna Fresh Mart*, 3 Nairobi branches, 35 days of trading)
  or to an empty account (onboarding flow).
- On an active payment link, **Simulate customer payment** to watch it go from Active to Paid.

## How payments behave

```
INITIATED → PROCESSING → AWAITING_CONFIRMATION → (PENDING) → SUCCESSFUL
                                              ↘ FAILED / CANCELLED / EXPIRED
SUCCESSFUL → PARTIALLY_REFUNDED → REFUNDED,  or → REVERSED
```

- **Paid = SUCCESSFUL + verified by the backend** (signed callback, status query or acquirer response).
  The app never infers success from an API response, an SMS or a screenshot.
- Pending payments show **Checking**, keep polling with back-off and offer **Check now** (status re-query).
- Every create (payment, refund, link) sends an `Idempotency-Key`; retries after timeouts reuse it.
  A duplicate provider callback is ignored by the engine (tested).
- Settlement figures distinguish *awaiting settlement*, *scheduled*, *processing* and *settled*.
  Net = gross − fees − refunds − reversals, computed by the ledger (tested).
- Reconciliation never edits records; investigate/resolve/reopen/notes append audit entries.

## Roles

| | Owner | Admin | Branch manager | Cashier | Accountant |
| --- | :-: | :-: | :-: | :-: | :-: |
| Accept payments | ✓ | ✓ | ✓ | ✓ | |
| See transactions | all | all | their branches | own only | all |
| Refunds | ✓ | ✓ | ✓ | | |
| Payment links | ✓ | ✓ | ✓ | | |
| Reports | ✓ | ✓ | ✓ | | ✓ |
| Settlements / reconciliation | ✓ | ✓ | | | ✓ |
| Settlement accounts | ✓ | | | | |
| Branches, team, business profile | ✓ | ✓ (no business profile) | | | |

The backend must enforce this on every request; the app only hides what a role can't use
(`src/domain/roles.ts`, mirrored by the mock).

## What is real vs. what is waiting on integrations

| Area | In this repo | Needed for go-live |
| --- | --- | --- |
| Mobile money | Full flow against the mock engine | Safaricom Daraja (STK Push, callbacks, Transaction Status), Airtel Money, T-Kash contracts; backend callback verification |
| Cards (Tap to Pay) | `SoftPosSdk` interface + demo implementation; device eligibility & activation flow | A certified PCI MPoC SoftPOS partner SDK + acquirer; native module; device attestation |
| QR | Demo EMVCo-style payload, clearly **not** KE-QR | KE-QR scheme integration (payload built by backend) |
| Payment links | Create/share/cancel/track; demo checkout | Hosted checkout page and payment orchestration |
| Settlements & recon | Mocked ledger, statements, exceptions | Bank/provider statement imports, settlement ledger |
| KYB | Document upload & review states | Compliance review back office |
| Push notifications | In-app list + settings | Push provider; send only after verification |

## Backend contract (summary)

`src/api/client.ts` lists every call; `src/api/createClient.ts` maps them to HTTP:

`/auth/*` · `/me`, `/me/active-branch` · `/merchant`, `/merchant/kyb/*` · `/capabilities` ·
`/payments` (+ `/{id}`, `/requery`, `/cancel`, `/softpos-result`, `/refunds`) · `/branches/{id}/qr` ·
`/payment-links` · `/branches` · `/employees` · `/activity` · `/devices` (+ `/softpos`) ·
`/dashboard` · `/reports/sales` · `/settlements` (+ `/summary`) · `/settlement-accounts` ·
`/reconciliation/summary|exceptions` · `/notifications` · `/me/notification-settings`.

Amounts are decimal strings; errors use the codes in `src/api/schemas/common.ts`
(e.g. `KYB_REQUIRED`, `METHOD_UNAVAILABLE`, `DEVICE_NOT_ELIGIBLE`, `REFUND_EXCEEDS_AMOUNT`, `FORBIDDEN`).

The backend implementing this contract is in [`backend/`](backend/README.md) (Django modular monolith:
merchants, team, providers, payments, sales, ledger, settlements, reconciliation, disputes, risk,
notifications, reports, audit, administration). Endpoint index: [backend/docs/api.md](backend/docs/api.md).

## Open questions

1. Which SoftPOS partner and acquirer will be used? This decides the native SDK and supported Android devices.
2. Settlement schedule and fee schedule per method (the mock's rates and daily payouts are invented).
3. Should branch managers see settlements for their branches, or only the business-wide team?
4. Payment link checkout: hosted by Welipa or by a payment partner?
5. Swahili copy for the Kenya pilot (the app is English-only today; the i18n structure is ready).

## Checks

`npm run check` runs TypeScript (strict), ESLint and 59 Jest tests, including the Payment Engine tests
(initiation vs verification, idempotency, duplicate callbacks, failed and pending payments, refunds,
branch and cashier permissions, settlement maths, reconciliation exceptions).
