# Provider integrations

A provider record is **not** an integration. `providers.Provider.status` says how far each one really is:
`PLANNED` (nothing built), `INTEGRATION_PENDING` (waiting for documentation, access or a contract),
`SANDBOX` (adapter built and tested), `CERTIFICATION`, `LIVE` (approved for real money), `SUSPENDED`.

A payment can use a provider in one of three modes (`registry.resolve`, fails closed):

| Mode | When | Money |
| --- | --- | --- |
| `SIMULATED` | Development/test only, `SANDBOX_PROVIDERS_ENABLED`, provider marked simulatable | None. Records are `DEMO-` marked |
| `PROVIDER_SANDBOX` | The merchant's own provider test credentials, never in production | None (provider's test environment) |
| `PRODUCTION` | Provider `LIVE` + `production_approved`, market live, merchant config `ACTIVE`, adapter implemented | Real |

Only a `SUPERADMIN` can mark a provider live, with recorded evidence. A provider with no built
integration cannot be marked live.

## Status today (Kenya pilot)

| Provider | Registry status | What exists | What is needed before live |
| --- | --- | --- | --- |
| **Safaricom M-Pesa (Daraja)** | `SANDBOX` | OAuth (cached token), STK Push (PayBill and Till), STK query, C2B URL registration and confirmation/validation callbacks, Transaction Status call, callback validation and deduplication, result-code mapping. Tested against mocked responses that follow Daraja's published formats. | Run against Safaricom's sandbox with real test credentials (the build environment couldn't reach it). Each merchant's Daraja go-live (shortcode, consumer key/secret, passkey) entered by an operator and activated. Public HTTPS callback URL. Optional Safaricom IP allow-list. Dynamic QR later; B2C/B2B and reversals are out of scope. |
| **Lipa Payments SoftPOS** | `INTEGRATION_PENDING` | Adapter interface (device registration, session, result verification, status query); every method raises `IntegrationPending`. Sandbox SoftPOS simulator for development. | Lipa's API documentation (the docs site was unreachable when this was built) and partner/sandbox access; confirmation that Kenyan acquiring and settlement are available to WELIPA's merchants; the certified SDK in the app. No endpoints were guessed. |
| Visa, Mastercard | `PLANNED` (card networks) | Shown as schemes on card payments | Accepted through the acquirer, not integrated directly. |
| Airtel Money Kenya | `INTEGRATION_PENDING` | Simulated in development only | API access and contract. |
| T-Kash | `PLANNED` | — | API access and contract. |
| Tanzania, Uganda, Rwanda providers (M-Pesa TZ, Airtel TZ, Mixx by Yas, HaloPesa, CRDB, NMB, MTN MoMo) | `PLANNED` | Registry records only; markets switched off | Market launch decision, licences, contracts and adapters. |

## Daraja sandbox mode (`PAYMENT_MODE=daraja_sandbox`)

- Credentials come from `DARAJA_*` in `backend/.env` (development) or the secret manager; they are never
  copied into the database, logged or returned. `python manage.py daraja_check` verifies presence (names
  only) and OAuth.
- Each merchant gets its own `PROVIDER_SANDBOX` configuration on first use that points at those
  environment credentials. A merchant's own configuration takes precedence.
- M-Pesa is never simulated in this mode: missing settings make M-Pesa unavailable with the reason.
  Other methods keep their current behaviour. `PAYMENT_MODE=mock` keeps full simulation.
- Refused in production (settings fail to start); `DARAJA_ENVIRONMENT` must be `sandbox`.
- Callback path: `/api/v1/payments/daraja/callback/{paymentId}/{secret}` (Daraja rejects URLs containing
  "mpesa"/"safaricom"; the earlier `/callbacks/mpesa/stk/...` route still works).
- The Daraja app must be subscribed to **M-Pesa Express Sandbox**. Without it, OAuth succeeds but STK Push
  and STK Query answer `404.001.03 Invalid Access Token` (seen on 2026-12-20; other products accepted the same token).
  Resolved the same day with a new app that has the product: STK Push accepted (`ResponseCode 0`), and the
  status query for the test MSISDN `254708374149` returned `1037 DS timeout user cannot be reached`.
- `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE` and `MPESA_PASSKEY` are accepted when
  the `DARAJA_*` name is not set. The token cache key is a keyed hash of the consumer key, so new
  credentials never reuse an old token.
- Safaricom's own answers are kept as `ProviderEvent` rows (`STK_PUSH_RESPONSE`, `STATUS_QUERY_RESPONSE`,
  `STK_CALLBACK`) with the original `errorCode`/`ResultCode` and description. Password, phone and PartyA
  are removed. Cashiers see the plain-language reason; support sees the raw code.

## Daraja specifics

- **Credentials are per merchant** (`MerchantProviderConfig`), encrypted at rest, write-only through
  the admin API (responses show `••••1234`). Nothing is configured globally.
- **STK Push**: password = base64(shortcode + passkey + timestamp), timestamp in EAT `YYYYmmddHHMMSS`;
  `CustomerPayBillOnline` for PayBill, `CustomerBuyGoodsOnline` for Till (PartyB = till number). Whole
  shillings only. The customer's phone is sent; **the M-Pesa PIN is never requested, collected or stored**
  — the customer enters it on their own phone.
- **Callback URL**: `{PUBLIC_BASE_URL}/api/v1/callbacks/mpesa/stk/{paymentId}/{token}`. The token is a
  random per-payment secret; only its hash is stored. Daraja callbacks are unsigned, so authenticity
  also relies on the matching `CheckoutRequestID`, an optional source-IP allow-list, deduplication
  (`stk:{CheckoutRequestID}:{ResultCode}`) and, for success, a confirming STK query.
- **Timeouts** leave the payment `UNKNOWN` and are resolved by query; the push is never repeated.
- **Result codes**: 0 success, 1 insufficient funds, 1032 cancelled, 1037 unreachable, 2001 wrong PIN,
  1019 expired, 1001 busy; others map to `MPESA_<code>`. STK query error `500.001.1001` = still processing.
- A payment confirmed by query alone has no M-Pesa receipt number (the query doesn't return it);
  C2B confirmations and statement imports fill the gap through reconciliation.
- Refunds: Daraja reversal is out of scope, so live refunds wait for an operator to record the
  provider's reference.

## Sandbox simulator (development only)

Mobile money outcome by the phone number's last four digits: `0001` cancelled, `0002` insufficient
funds, `0003` lost callback (query finds it paid), `0004` duplicate callback, `0005` never answers,
anything else succeeds after ~9 s. Card: SDK token `demo-sdk.<SCHEME>.<last4>`; `0002` declines,
`0005` times out (then resolves by query). Device attestation `demo-attestation.eligible…` activates
Tap to Pay. All of it is refused when `SANDBOX_PROVIDERS_ENABLED` is off, which production forces.
