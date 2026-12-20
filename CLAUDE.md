# Welipa Business — merchant app and backend

Expo + React Native + TypeScript (strict). The merchant side of Welipa: businesses accept
mobile money (M-Pesa, Airtel Money, T-Kash), Tap to Pay cards (via a certified SoftPOS SDK),
QR and payment links, then track transactions, settlements and reconciliation across branches
and staff. Kenya pilot first (KES, Africa/Nairobi, +254); Tanzania is prepared but off.
The app runs against `src/api/mock` (default) or the real backend in `backend/` (Django; see
`backend/README.md` and its own rules there). The mock simulates the Payment Engine and enforces the same
rules the backend does; keep the two in step. `src/api/__tests__/backendContract.test.ts` checks the backend
against the app's schemas (`WELIPA_BACKEND_URL=http://127.0.0.1:8000 npx jest backendContract`).
Business only: never add consumer, wallet or personal-finance features to either side.

Built on the consumer app's foundation (`pjmajulecyber/welipa`): same tokens, components, API
pattern, auth/passcode flow and safety rules. Keep the two visually and structurally aligned.

## Commands

```bash
npm install
npm start                 # Expo dev server (mock API by default)
npm run typecheck         # tsc --noEmit
npm run lint              # eslint (expo config + react-hooks rules)
npm test                  # jest
npm run check             # typecheck + lint + test
npm run preview           # export web build to dist/ and serve it on :8081
npm run qa:layout         # overlap / overflow / clipping audit of every screen (preview must be running)
```

Add Expo packages with `npx expo install <pkg>`. `EXPO_PUBLIC_API_MODE=mock|http` picks the API
implementation (default `mock`).

## Structure

```
app/                Expo Router routes only; each renders a feature screen.
  (app)/(tabs)/     Home, Payments, Transactions, Business, Profile (role-aware)
src/api/            client.ts (ApiClient), createClient.ts (paths, Idempotency-Key, Zod),
                    schemas/ (contract), http/ (fetch), mock/ (engine, seed, scenarios, transport)
src/domain/         roles.ts (role → permissions), markets.ts (KE/TZ settings)
src/softpos/        SoftPosSdk interface; demo (mock only) and "unavailable" implementations
src/features/       accept, payments, transactions, links, qr, branches, team, devices,
                    settlements, reconciliation, reports, business, onboarding, profile,
                    notifications, dashboard, me, auth, receipt (POS slip), tapdemo (Tap to Pay demo)
src/components/     shared UI (tokens only): HeroSurface, Tiles, Charts, Sheet, Segmented, Motion…
src/lib/            money (Decimal), dates (EAT business days), documents (CSV/PDF), phone, mask
src/dev/            dev tools; mockBridge.ts is the ONLY non-api file allowed to load the mock
```

Screens → feature hooks → `useApi()` → `ApiClient`. Screens never import `src/api/mock` (ESLint).

## Rules that must never be broken

1. **Paid means verified.** Show Paid, issue receipts, count sales and send success notifications
   only for `SUCCESSFUL` payments with `verification.verified`. A successful API call is never a payment.
   The mapping lives only in `src/features/payments/status.ts`; unknown → "Checking".
2. Pending/timeout is not failure: show "Checking", keep polling, offer a status re-query, tell the
   cashier not to hand over goods or start a second charge.
3. One intent = one payment: `useIdempotencyKey(fingerprint)` for payments, refunds and links;
   retries reuse the key. Same key + different body → `CONFLICT`.
4. Never collect, display, store or log PINs, card numbers or CVV. Cards go through the certified
   SoftPOS SDK only; the app passes the SDK's opaque result token to the backend. No custom kernel.
5. Unsupported devices/methods say so with a reason (capabilities from the backend). Never pretend.
6. Money is never a float: decimal strings on the wire, `Decimal` in code, `formatMoney` for display.
7. Settlement states are distinct: awaiting/scheduled/processing money is never shown as deposited.
8. Reconciliation is append-only: actions add audit entries; payment records are never edited.
9. Permissions are enforced by the backend on every call; the UI only hides/disables. Cashiers
   never see settlement figures or change settlement accounts.
10. No persistent demo badges, banners or labels in the UI. Demo Mode is explained once, by the dismissible
    `DemoNotice` on Tap to Pay (acknowledgement stored with the demo state). Records keep their marking:
    demo/sandbox transactions, receipts, statuses ("Demo approved (simulated)"), `DEMO-` references and printed or
    exported documents always identify simulated data. Never claim live payments work.
11. The Tap to Pay demo (`src/features/tapdemo`) never calls the payment API or reads a card. Its results live
    in their own device-local store, are marked DEMO in records and receipts, and are never counted in sales, settlements or reports.
12. Receipts are POS payment receipts, never invoices: only for verified SUCCESSFUL payments (or an approved,
    DEMO-marked demo). Auth codes and masked cards come only from the backend; nothing is invented.
    Printing prints the receipt document only (`printHtml`), never the app screen.

Layout and visual rules (classic UI, see `docs/design/overlap-findings.md`):
- One radius (`radius.surface` = 12, `pill` only for chips and badges), one 4pt spacing scale, one
  page margin per breakpoint (`layout.margin`: 16 / 24 / 32 for compact < 600, medium, expanded ≥ 1024).
- `Screen width="wide"` (1200) for dashboards, lists and reports; default `narrow` (720) for forms and details.
- Every group of tiles, buttons or fields side by side goes in `Grid` (columns from measured width and
  `minItemWidth`, balanced rows). No ad-hoc `flexWrap` rows of fixed-width cards.
- Use `Section` (heading + whitespace) for page structure; `Card` only for content that belongs together.
- Never position normal content absolutely, never use negative margins, never hide overflow or raise
  `zIndex` to make things fit, and do not truncate names with `numberOfLines`.
- `HeroSurface` is flat brand colour (no gradients). At most one per screen.
- Check layouts with `npm run qa:layout` (Playwright bounding-box audit; needs `npm run preview` running).

Motion: navigation, tabs, sheets, dialogs, cards, charts and skeletons do not animate; pressed/focus states
are immediate. The one prominent animation is `SuccessMark` (self-drawing checkmark) on the dedicated Payment Successful
screen (`/payment-success/[id]`), shown only for a
verified payment or an approved demo, and static under reduced motion.

Other conventions: all text in `src/i18n/en.json`; every data screen handles loading, empty, error
and offline; motion via Reanimated, respecting `useReducedMotion`; chart colours by fixed method slot
(`METHOD_SLOT`), always with direct labels; no hard-coded colours in screens except QR (dark on white).
