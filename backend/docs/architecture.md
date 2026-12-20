# Architecture

A modular monolith. Each Django app owns its models and services; views stay thin and call
services. Cross-app calls go through service functions, not other apps' views.

```
app (Expo) ──HTTPS──▶ /api/v1 (DRF views) ──▶ services ──▶ PostgreSQL
                                   │                 └──▶ integrations/* ──▶ Safaricom, Lipa (pending)
providers ──callbacks──▶ /api/v1/callbacks/*         Celery beat ──▶ requery, expiry, settlement, recon
```

## Merchants

Statuses: `REGISTERED → PENDING_VERIFICATION → UNDER_REVIEW → APPROVED → ACTIVE`, plus `REJECTED`,
`SUSPENDED`, `CLOSED`. Transitions are a fixed table (`merchants/services.TRANSITIONS`); every change
writes an append-only `MerchantStatusEvent` and an audit entry. Approval needs every KYB document the
country and category require to be **accepted** by compliance (`approval_blockers`), plus beneficial
owners and a clear sanctions screening where those are required (always in production). `APPROVED`
becomes `ACTIVE` on the first verified live payment. A merchant can also be `restricted` (cards and
links off, mobile money on).

The app sees a simplified `kybStatus`: `UNVERIFIED`, `UNDER_REVIEW`, `VERIFIED`, `RESTRICTED`, `SUSPENDED`.

Live collection needs `APPROVED`/`ACTIVE`, an active branch with the method enabled, an approved
provider in a live market, and the merchant's own active provider configuration.

## Roles and isolation

Roles: Owner, Administrator, Branch Manager, Cashier, Finance Officer (`ACCOUNTANT`), and custom
roles that **narrow** a base role (Auditor and Finance Officer templates are provided). Permissions are
checked in every view (`common/api.need`). Owner-only: changing settlement accounts and business
details. Nobody can grant a permission they don't hold, change their own access, or touch the owner.

Every query is scoped by the caller's merchant (and branch for branch-bound staff); objects of
another merchant are **not found** rather than forbidden, so their existence isn't revealed.

## Payment lifecycle

Internal statuses: `CREATED, PENDING, AWAITING_AUTHORIZATION, PROCESSING, SUCCESSFUL, FAILED, UNKNOWN,
RECONCILING, CANCELLED, EXPIRED, REVERSAL_PENDING, REVERSED`. The app receives its own vocabulary:

| Internal | App (`status`) |
| --- | --- |
| CREATED | INITIATED |
| PENDING, PROCESSING | PROCESSING |
| AWAITING_AUTHORIZATION | AWAITING_CONFIRMATION |
| UNKNOWN, RECONCILING, REVERSAL_PENDING | PENDING ("Checking") |
| SUCCESSFUL | SUCCESSFUL, PARTIALLY_REFUNDED or REFUNDED (from completed refunds) |
| FAILED, CANCELLED, EXPIRED, REVERSED | same |

The internal status is also returned as `internalStatus`.

Orchestration (`payments/engine.py`):

1. Authenticate the employee, resolve merchant, branch and device; check permission and branch.
2. Validate amount (decimal string), currency, phone (E.164, market prefix).
3. Look up the `Idempotency-Key` (per merchant). Same key + same body returns the same payment; a
   different body is `CONFLICT`.
4. Check merchant approval, branch status and method, and risk limits (min/max, daily, phone velocity).
5. Resolve the provider and adapter (`providers/registry.resolve`); fail closed if not allowed.
6. Quote fees and **snapshot** them on the payment (amount, fee, provider fee, WELIPA fee, net).
7. Persist the payment (`CREATED`) and its first timeline event.
8. Start with the provider: an STK push, a SoftPOS session or a QR payload.
9. On acknowledgement: `PENDING → AWAITING_AUTHORIZATION`. **An acknowledgement is not a payment.**
10. On provider error: `FAILED` with the provider's reason. On timeout or network error: `UNKNOWN`
    (we don't know whether the prompt reached the customer), with **no second push**.
11. Callback arrives: validated (per-payment secret URL token, optional IP allow-list, matching
    `CheckoutRequestID`), stored once (dedupe key), and applied.
12. A success callback moves to `PROCESSING` and is **verified with a status query** before it can
    become `SUCCESSFUL` (`mark_successful` is the only path, and the database refuses `SUCCESSFUL`
    without `verified`).
13. Amount mismatch, success after a final failure, or a reused provider reference send the payment to
    `RECONCILING` and open a reconciliation exception; nothing is silently changed.
14. On success: ledger capture journal, POS receipt, sale completed, link marked paid, notifications.
15. Unresolved payments are re-queried with backoff by Celery beat; after the window they become
    reconciliation exceptions. An unresolved payment never triggers a new charge.

Card payments: the app's certified SoftPOS SDK reads the card; the backend only creates the session and
verifies the SDK's opaque result token with the acquirer (no PAN, CVV or PIN ever reaches WELIPA).

## Sales and receipts

A `Sale` (what was sold) is separate from the `Payment` (how it was paid). A receipt is issued only
for a verified `SUCCESSFUL` payment, numbered per merchant, `DEMO-RCT…` for sandbox, rendered as PDF,
shareable by link. The app keeps the Payment Successful screen separate from the receipt screen.

## Ledger

Agency model: WELIPA records what providers owe merchants; it never holds merchant funds.

| Event | Debit | Credit |
| --- | --- | --- |
| Capture | Provider clearing (gross) | Merchant payable (net), provider fees, WELIPA fee revenue |
| Refund | Merchant payable | Provider clearing |
| Settlement paid | Merchant payable (net), provider fees | Provider clearing |
| Correction | Mirror journal of the original (`reverse`) | |

PostgreSQL triggers enforce: every journal balances (deferred check), one currency per journal, and
entries/journals are append-only (no UPDATE or DELETE). Sandbox journals live on separate accounts.

## Settlements

`build_batches` groups verified, unsettled payments from completed business days into one expected
payout per provider. That is a record of what the provider should pay, **not money received**:
payments move `UNSETTLED → PENDING → PROCESSING → SETTLED`, and `SETTLED` needs the provider's payout
reference (database constraint). No verified account → `ON_HOLD`.

## Reconciliation

Automated: stuck payments and statement imports (provider, acquirer, settlement reports) are matched
against WELIPA records and open typed exceptions (missing confirmation, amount mismatch, duplicate,
unmatched on either side, refund/settlement discrepancy, reversal). Manual: notes, investigate,
resolve with a code, reopen. Every action appends an audit entry; payment records are never edited.

## Refunds and disputes

A refund record never moves money by itself. Sandbox refunds complete after a short delay with a
`DEMO-RF…` reference. Live refunds stay `REQUESTED` until an operator completes them with the
provider's reference (Daraja reversal/B2C is out of scope). Disputes track chargebacks with evidence,
notes and outcomes.

## Background jobs (Celery beat)

| Task | Every |
| --- | --- |
| Re-query unresolved payments | 1 min |
| Expire payment links | 5 min |
| Build settlement batches | 1 h |
| Reconciliation sweep | 1 h |
