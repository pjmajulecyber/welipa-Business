import { Decimal } from 'decimal.js';

import { BUSINESS_WIDE_ROLES, can, ROLE_PERMISSIONS } from '@/domain/roles';
import { addDays, businessDayKey } from '@/lib/dates';

import { ApiError } from '../errors';
import {
  AddSettlementAccountRequestSchema,
  BranchInputSchema,
  type Branch,
  type Capabilities,
  CreateMerchantRequestSchema,
  CreatePaymentLinkRequestSchema,
  CreatePaymentRequestSchema,
  type Employee,
  InviteEmployeeRequestSchema,
  KybDocumentUploadSchema,
  LoginRequestSchema,
  type MethodAvailability,
  type OtpChallenge,
  type Payment,
  type PaymentMethod,
  type Permission,
  ReconActionRequestSchema,
  RecoveryRequestSchema,
  RefundRequestSchema,
  RegisterRequestSchema,
  SoftPosResultSchema,
  type Tokens,
  UpdateEmployeeRequestSchema,
  UpdateMerchantRequestSchema,
  VerifyPhoneRequestSchema,
} from '../schemas';
import type { Transport, TransportRequest, TransportResponse } from '../transport';
import { loadDb, type MockDb, type MockPayment, scheduleSave, type Step } from './db';
import {
  advance,
  advanceAll,
  dayOf,
  dayRange,
  FAILED_STATUSES,
  groupTotals,
  isSale,
  nextId,
  OFFSET,
  PENDING_STATUSES,
  publicPayment,
  SALE_STATUSES,
  sumAmounts,
  today,
} from './engine';
import { LIMITS, MOCK_OTP, PROVIDERS, type ProviderId } from './fixtures';
import { buildDemoQr } from './qr';
import { buildEmptySeed } from './seed';

/**
 * In-memory Welipa Payment Engine that speaks the same JSON as the real API. Selected with
 * EXPO_PUBLIC_API_MODE=mock (the default). Never imported by screens or features.
 *
 * It enforces the same rules the backend must: permissions on every route, idempotency on
 * money-moving POSTs, SUCCESSFUL only after verification, refunds within the paid amount, and
 * reconciliation actions that only append to an audit trail.
 */

export type MockOptions = { latency?: [number, number]; now?: () => number };

const ACCESS_TTL = 15 * 60_000;
const S = 1000;

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message ?? code);
  }
}

const ok = (body: unknown, status = 200): TransportResponse => ({ status, body });
const iso = (ms: number) => new Date(ms).toISOString();
const rand = () => Math.random().toString(36).slice(2, 10);

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } }, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(422, 'VALIDATION', 'Invalid request');
  return r.data;
}

function issueTokens(sid: string, now: number): Tokens {
  const exp = now + ACCESS_TTL;
  return { accessToken: `mock-at.${sid}.${exp}`, refreshToken: `mock-rt.${sid}`, accessTokenExpiresAt: iso(exp) };
}

function challenge(db: MockDb, phone: string, purpose: 'register' | 'login' | 'recovery', now: number, deviceId?: string): OtpChallenge {
  const id = `ch-${rand()}`;
  const expiresAt = iso(now + 5 * 60_000);
  db.challenges[id] = { phone, purpose, expiresAt, deviceId };
  return { challengeId: id, resendAfterSeconds: 30, expiresAt, codeLength: 6 };
}

type Session = { sid: string; employee: Employee; deviceId: string; activeBranchId: string | null };
type Ctx = { db: MockDb; now: number; req: TransportRequest; params: string[]; session: Session | null };
type Handler = (ctx: Ctx) => TransportResponse | Promise<TransportResponse>;
type Route = { method: TransportRequest['method']; pattern: RegExp; auth: boolean; handler: Handler };

const routes: Route[] = [];
function route(method: Route['method'], path: string, handler: Handler, auth = true) {
  const pattern = new RegExp('^' + path.replace(/\{[^}]+\}/g, '([^/]+)') + '$');
  routes.push({ method, pattern, auth, handler });
}

// ---------- Access helpers ----------

function sess(ctx: Ctx): Session {
  if (!ctx.session) throw new HttpError(401, 'UNAUTHORIZED');
  return ctx.session;
}

function need(ctx: Ctx, ...anyOf: Permission[]): Employee {
  const e = sess(ctx).employee;
  if (!anyOf.some((p) => can(e.permissions, p))) throw new HttpError(403, 'FORBIDDEN', 'You do not have permission to do this.');
  return e;
}

function merchantOf(db: MockDb) {
  if (!db.merchant) throw new HttpError(404, 'NOT_FOUND', 'No business set up yet');
  return db.merchant;
}

function isBusinessWide(e: Employee) {
  return BUSINESS_WIDE_ROLES.includes(e.role);
}

function branchAllowed(e: Employee, branchId: string) {
  return isBusinessWide(e) || e.branchIds.includes(branchId);
}

function visibleBranches(db: MockDb, e: Employee): Branch[] {
  return db.branches.filter((b) => branchAllowed(e, b.id));
}

/** Server-side scope of transactions for this employee. */
function visiblePayments(db: MockDb, e: Employee): MockPayment[] {
  if (can(e.permissions, 'VIEW_ALL_TRANSACTIONS')) return db.payments;
  if (can(e.permissions, 'VIEW_BRANCH_TRANSACTIONS')) return db.payments.filter((p) => e.branchIds.includes(p.branchId));
  if (can(e.permissions, 'VIEW_OWN_TRANSACTIONS')) return db.payments.filter((p) => p.cashierId === e.id);
  return [];
}

function findPayment(ctx: Ctx, id: string): MockPayment {
  const e = sess(ctx).employee;
  const p = visiblePayments(ctx.db, e).find((x) => x.id === id);
  if (!p) throw new HttpError(404, 'NOT_FOUND');
  advance(ctx.db, p, ctx.now);
  return p;
}

function logActivity(db: MockDb, s: Session, action: MockDb['activity'][number]['action'], detail: string | null, branchId: string | null, now: number) {
  const device = db.devices.find((d) => d.id === s.deviceId);
  db.activity.unshift({ id: nextId(db, 'a-'), employeeId: s.employee.id, action, detail, branchId, deviceName: device?.name ?? null, at: iso(now) });
}

function idempotent<T>(db: MockDb, req: TransportRequest, scope: string, make: () => { id: string; value: T }, find: (id: string) => T | undefined): { value: T; replay: boolean } {
  const key = req.headers?.['Idempotency-Key'];
  if (!key) throw new HttpError(422, 'VALIDATION', 'Idempotency-Key header is required');
  const fingerprint = JSON.stringify(req.body ?? null);
  const k = `${scope}:${key}`;
  const prior = db.idempotency[k];
  if (prior) {
    if (prior.fingerprint !== fingerprint) throw new HttpError(409, 'CONFLICT', 'This Idempotency-Key was used for a different request');
    const found = find(prior.id);
    if (found) return { value: found, replay: true };
  }
  const made = make();
  db.idempotency[k] = { id: made.id, fingerprint };
  return { value: made.value, replay: false };
}

// ---------- Capabilities ----------

function capabilitiesFor(db: MockDb, s: Session, branchId: string | null): Capabilities {
  const m = merchantOf(db);
  const e = s.employee;
  const branch = branchId ? db.branches.find((b) => b.id === branchId) : null;
  const device = db.devices.find((d) => d.id === s.deviceId);
  const providerDown = db.scenario === 'provider_unavailable';
  const one = (method: PaymentMethod): MethodAvailability => {
    const perm: Permission = method === 'PAYMENT_LINK' ? 'MANAGE_PAYMENT_LINKS' : 'ACCEPT_PAYMENTS';
    let reason: MethodAvailability['reason'] = null;
    if (!can(e.permissions, perm)) reason = 'NO_PERMISSION';
    else if (m.kybStatus === 'UNVERIFIED' || m.kybStatus === 'UNDER_REVIEW' || m.kybStatus === 'SUSPENDED') reason = 'KYB_REQUIRED';
    else if (m.kybStatus === 'RESTRICTED' && (method === 'CARD_SOFTPOS' || method === 'PAYMENT_LINK')) reason = 'NOT_APPROVED';
    else if (!branch || branch.status !== 'ACTIVE' || !branch.enabledMethods.includes(method)) reason = 'BRANCH_DISABLED';
    else if (method === 'CARD_SOFTPOS' && device?.softpos !== 'ACTIVE') reason = 'DEVICE_NOT_ELIGIBLE';
    else if (method === 'MOBILE_MONEY' && providerDown) reason = 'PROVIDER_DOWN';
    const providers =
      method === 'MOBILE_MONEY' || method === 'QR' || method === 'PAYMENT_LINK'
        ? Object.values(PROVIDERS).map((p) => ({ id: p.id, name: p.name, available: p.available && !(providerDown && p.id === 'mpesa-ke'), note: providerDown && p.id === 'mpesa-ke' ? 'Not responding right now' : p.note }))
        : [{ id: 'acq-demo', name: 'Visa · Mastercard', available: true, note: null }];
    return { method, available: reason === null, reason, sandbox: true, providers };
  };
  return { branchId, deviceId: s.deviceId, currency: m.currency, methods: (['MOBILE_MONEY', 'CARD_SOFTPOS', 'QR', 'PAYMENT_LINK'] as const).map(one), limits: LIMITS };
}

// ---------- Tick: everything time-based ----------

function tick(db: MockDb, now: number) {
  advanceAll(db, now);
  for (const l of db.links) {
    if (l.status === 'ACTIVE' && Date.parse(l.expiresAt) <= now) l.status = 'EXPIRED';
  }
  // Mock compliance review: approves 20 s after submission (dev convenience only).
  if (db.merchant && db.kyb.status === 'UNDER_REVIEW' && db.kyb.submittedAt && Date.parse(db.kyb.submittedAt) + 20 * S <= now) {
    db.kyb.status = 'VERIFIED';
    db.kyb.reviewedAt = iso(now);
    db.kyb.documents = db.kyb.documents.map((d) => ({ ...d, status: 'ACCEPTED' }));
    db.merchant.kybStatus = 'VERIFIED';
    db.notifications.unshift({ id: nextId(db, 'n-'), kind: 'VERIFICATION', title: 'Business verified', body: 'You can now accept payments with Welipa Business.', at: iso(now), read: false, target: { type: 'kyb', id: 'kyb' } });
  }
}

// ---------- Auth ----------

route(
  'POST',
  '/auth/register',
  ({ db, req, now }) => {
    const body = parse(RegisterRequestSchema, req.body);
    if (db.employees.some((e) => e.phone === body.phone)) throw new HttpError(409, 'CONFLICT', 'This number already has a Welipa Business account. Sign in instead.');
    // The mock is single-tenant: a new owner starts a fresh, empty business.
    Object.assign(db, buildEmptySeed(now, db.scenario, body.phone));
    return ok(challenge(db, body.phone, 'register', now));
  },
  false,
);

route(
  'POST',
  '/auth/login',
  ({ db, req, now }) => {
    const body = parse(LoginRequestSchema, req.body);
    const e = db.employees.find((x) => x.phone === body.phone);
    if (!e || e.status === 'REMOVED') throw new HttpError(404, 'NOT_FOUND');
    if (e.status === 'SUSPENDED') throw new HttpError(403, 'ACCOUNT_LOCKED', 'Your access has been suspended by the business owner.');
    return ok(challenge(db, body.phone, 'login', now, body.deviceId));
  },
  false,
);

route(
  'POST',
  '/auth/recovery',
  ({ db, req, now }) => {
    const body = parse(RecoveryRequestSchema, req.body);
    if (!db.employees.some((x) => x.phone === body.phone && x.status !== 'REMOVED')) throw new HttpError(404, 'NOT_FOUND');
    return ok(challenge(db, body.phone, 'recovery', now));
  },
  false,
);

route(
  'POST',
  '/auth/verify-phone',
  ({ db, req, now }) => {
    const body = parse(VerifyPhoneRequestSchema, req.body);
    const ch = db.challenges[body.challengeId];
    if (!ch || Date.parse(ch.expiresAt) < now || body.code !== MOCK_OTP) throw new HttpError(400, 'INVALID_OTP');
    delete db.challenges[body.challengeId];
    const e = db.employees.find((x) => x.phone === ch.phone);
    if (!e) throw new HttpError(404, 'NOT_FOUND');
    if (e.status === 'INVITED') e.status = 'ACTIVE';
    e.lastActiveAt = iso(now);
    const sid = rand();
    const deviceId = `dev-local-${(ch.deviceId ?? 'this-device').replace(/[^a-z0-9-]/gi, '')}`;
    if (!db.devices.some((d) => d.id === deviceId)) {
      db.devices.push({ id: deviceId, name: 'This phone', model: 'Android phone', platform: 'android', branchId: e.branchIds[0] ?? db.branches[0]?.id ?? null, assignedEmployeeId: e.id, softpos: 'ELIGIBLE', softposReason: null, registeredAt: iso(now), lastSeenAt: iso(now), current: false });
    }
    db.sessions[sid] = { employeeId: e.id, deviceId, activeBranchId: null };
    db.activity.unshift({ id: nextId(db, 'a-'), employeeId: e.id, action: 'SIGNED_IN', detail: null, branchId: null, deviceName: 'This phone', at: iso(now) });
    return ok({ tokens: issueTokens(sid, now), isNewUser: !db.merchant });
  },
  false,
);

route(
  'POST',
  '/auth/refresh',
  ({ db, req, now }) => {
    const rt = (req.body as { refreshToken?: string } | undefined)?.refreshToken ?? '';
    const sid = /^mock-rt\.(.+)$/.exec(rt)?.[1];
    if (!sid || !db.sessions[sid]) throw new HttpError(401, 'UNAUTHORIZED');
    return ok(issueTokens(sid, now));
  },
  false,
);

route('POST', '/auth/logout', (ctx) => {
  delete ctx.db.sessions[sess(ctx).sid];
  return ok({});
});

// ---------- Me, merchant, KYB ----------

function meBody(db: MockDb, s: Session) {
  const e = s.employee;
  const fallback = e.branchIds[0] ?? visibleBranches(db, e)[0]?.id ?? null;
  const active = s.activeBranchId && branchAllowed(e, s.activeBranchId) && db.branches.some((b) => b.id === s.activeBranchId) ? s.activeBranchId : fallback;
  return { employee: e, merchantId: db.merchant?.id ?? null, activeBranchId: active, deviceId: s.deviceId };
}

route('GET', '/me', (ctx) => ok(meBody(ctx.db, sess(ctx))));

route('PUT', '/me/active-branch', (ctx) => {
  const s = sess(ctx);
  const branchId = (ctx.req.body as { branchId?: string } | undefined)?.branchId ?? '';
  if (!ctx.db.branches.some((b) => b.id === branchId) || !branchAllowed(s.employee, branchId)) throw new HttpError(403, 'FORBIDDEN', 'You are not assigned to this branch.');
  const rec = ctx.db.sessions[s.sid];
  if (rec) rec.activeBranchId = branchId;
  return ok(meBody(ctx.db, { ...s, activeBranchId: branchId }));
});

route('GET', '/merchant', ({ db }) => ok(merchantOf(db)));

route('POST', '/merchant', (ctx) => {
  const { db, now, req } = ctx;
  const s = sess(ctx);
  if (db.merchant) throw new HttpError(409, 'CONFLICT', 'Business already set up');
  if (s.employee.role !== 'OWNER') throw new HttpError(403, 'FORBIDDEN');
  const body = parse(CreateMerchantRequestSchema, req.body);
  const currency = body.country === 'TZ' ? 'TZS' : 'KES';
  db.merchant = {
    id: `m-${rand()}`,
    legalName: body.legalName,
    tradingName: body.tradingName,
    registrationNumber: null,
    taxId: null,
    category: body.category,
    country: body.country,
    currency,
    timeZone: body.country === 'TZ' ? 'Africa/Dar_es_Salaam' : 'Africa/Nairobi',
    address: body.address,
    city: body.city,
    contactPhone: s.employee.phone,
    contactEmail: null,
    ownerName: `${body.ownerFirstName} ${body.ownerLastName}`,
    kybStatus: 'UNVERIFIED',
    kybNote: null,
    createdAt: iso(now),
  };
  s.employee.firstName = body.ownerFirstName;
  s.employee.lastName = body.ownerLastName;
  db.branches.push({ id: `b-${rand()}`, name: 'Main branch', address: body.address, city: body.city, country: body.country, phone: null, managerId: null, status: 'ACTIVE', enabledMethods: ['MOBILE_MONEY', 'QR', 'CARD_SOFTPOS', 'PAYMENT_LINK'], tillLabel: null, createdAt: iso(now) });
  for (const d of db.devices) if (!d.branchId) d.branchId = db.branches[0]?.id ?? null;
  return ok(db.merchant, 201);
});

route('PATCH', '/merchant', (ctx) => {
  need(ctx, 'MANAGE_BUSINESS');
  const m = merchantOf(ctx.db);
  Object.assign(m, parse(UpdateMerchantRequestSchema, ctx.req.body));
  return ok(m);
});

route('GET', '/merchant/kyb', (ctx) => {
  merchantOf(ctx.db);
  return ok(ctx.db.kyb);
});

route('POST', '/merchant/kyb/documents', (ctx) => {
  need(ctx, 'MANAGE_BUSINESS');
  const body = parse(KybDocumentUploadSchema, ctx.req.body);
  const d = ctx.db.kyb.documents.find((x) => x.type === body.type);
  if (!d) throw new HttpError(422, 'VALIDATION');
  d.status = 'SUBMITTED';
  d.submittedAt = iso(ctx.now);
  d.note = null;
  return ok(ctx.db.kyb);
});

route('POST', '/merchant/kyb/submit', (ctx) => {
  need(ctx, 'MANAGE_BUSINESS');
  const m = merchantOf(ctx.db);
  const kyb = ctx.db.kyb;
  if (kyb.documents.some((d) => d.status === 'MISSING' || d.status === 'REJECTED')) throw new HttpError(422, 'VALIDATION', 'Upload every document first');
  kyb.status = 'UNDER_REVIEW';
  kyb.submittedAt = iso(ctx.now);
  m.kybStatus = 'UNDER_REVIEW';
  return ok(kyb);
});

route('POST', '/merchant/kyb/requests/{id}', (ctx) => {
  need(ctx, 'MANAGE_BUSINESS');
  const r = ctx.db.kyb.requests.find((x) => x.id === ctx.params[0]);
  if (!r) throw new HttpError(404, 'NOT_FOUND');
  r.answered = true;
  return ok(ctx.db.kyb);
});

route('GET', '/capabilities', (ctx) => {
  const s = sess(ctx);
  const q = ctx.req.query?.branchId;
  const branchId = typeof q === 'string' ? q : meBody(ctx.db, s).activeBranchId;
  return ok(capabilitiesFor(ctx.db, s, branchId));
});

// ---------- Payment Engine ----------

function mobileMoneyScript(scenario: MockDb['scenario'], t: number, provider: string): Step[] {
  const steps: Step[] = [
    { atMs: t + 0.8 * S, status: 'PROCESSING', source: 'WELIPA', note: `Payment request sent to ${provider}` },
    { atMs: t + 2.5 * S, status: 'AWAITING_CONFIRMATION', source: 'PROVIDER', note: 'Customer prompted on their phone' },
  ];
  const confirmed = (at: number): Step[] => [
    { atMs: at, source: 'PROVIDER', note: 'Confirmation callback received. Verifying with the provider.' },
    { atMs: at + 1.2 * S, status: 'SUCCESSFUL', source: 'WELIPA', note: 'Confirmation verified', verify: 'PROVIDER_CALLBACK', customer: { name: 'JOHN K.' } },
  ];
  switch (scenario) {
    case 'customer_declined':
      return [...steps, { atMs: t + 9 * S, status: 'FAILED', source: 'PROVIDER', note: 'Customer cancelled the request', fail: { code: 'CUSTOMER_CANCELLED', reason: 'The customer cancelled the request on their phone.' } }];
    case 'insufficient_funds':
      return [...steps, { atMs: t + 9 * S, status: 'FAILED', source: 'PROVIDER', note: 'Insufficient balance', fail: { code: 'INSUFFICIENT_FUNDS', reason: 'The customer does not have enough money in their account.' } }];
    case 'timeout_pending':
      return [
        ...steps,
        { atMs: t + 30 * S, status: 'PENDING', source: 'WELIPA', note: 'No confirmation yet. Checking with the provider.' },
        { atMs: t + 75 * S, source: 'WELIPA', note: 'Status query: provider reports the payment completed' },
        { atMs: t + 76 * S, status: 'SUCCESSFUL', source: 'WELIPA', note: 'Confirmation verified', verify: 'STATUS_QUERY', customer: { name: 'MARY W.' } },
      ];
    case 'duplicate_callback':
      return [...steps, ...confirmed(t + 9 * S), { atMs: t + 13 * S, source: 'PROVIDER', note: 'Duplicate confirmation received and ignored. The payment was counted once.' }];
    default:
      return [...steps, ...confirmed(t + 9 * S)];
  }
}

function newPayment(db: MockDb, s: Session, method: PaymentMethod, amount: string, currency: string, branchId: string, description: string | null, now: number): MockPayment {
  const id = nextId(db, 'p-');
  const key = businessDayKey(now, OFFSET).replace(/-/g, '').slice(2);
  return {
    id,
    reference: `WLP-${key}-${id.slice(-4)}`,
    method,
    provider: null,
    amount: new Decimal(amount).toFixed(),
    currency,
    fee: null,
    net: null,
    status: 'INITIATED',
    settlementStatus: 'NOT_APPLICABLE',
    settlementId: null,
    branchId,
    cashierId: s.employee.id,
    deviceId: s.deviceId,
    description,
    customer: { name: null, phoneMasked: null, cardScheme: null, cardLast4: null },
    providerReference: null,
    acquirerReference: null,
    verification: { verified: false, verifiedAt: null, source: null },
    failureCode: null,
    failureReason: null,
    qr: null,
    softposSession: null,
    linkId: null,
    refundedAmount: '0',
    refunds: [],
    timeline: [{ status: 'INITIATED', at: iso(now), source: 'CASHIER', note: null }],
    expiresAt: null,
    createdAt: iso(now),
    updatedAt: iso(now),
    sandbox: true,
    script: [],
    live: true,
    refundDue: {},
  };
}

route('POST', '/payments', (ctx) => {
  const { db, now, req } = ctx;
  const s = sess(ctx);
  need(ctx, 'ACCEPT_PAYMENTS');
  const m = merchantOf(db);
  const body = parse(CreatePaymentRequestSchema, req.body);
  if (!branchAllowed(s.employee, body.branchId) || !db.branches.some((b) => b.id === body.branchId)) throw new HttpError(403, 'FORBIDDEN', 'You are not assigned to this branch.');
  if (body.currency !== m.currency) throw new HttpError(422, 'VALIDATION', 'Wrong currency');
  const amount = new Decimal(body.amount);
  if (amount.lt(LIMITS.minAmount) || amount.gt(LIMITS.maxAmount)) throw new HttpError(422, 'LIMIT_EXCEEDED', undefined, LIMITS);
  const cap = capabilitiesFor(db, { ...s, activeBranchId: body.branchId }, body.branchId).methods.find((x) => x.method === body.method);
  if (!cap?.available) {
    if (cap?.reason === 'PROVIDER_DOWN') throw new HttpError(503, 'PROVIDER_UNAVAILABLE');
    if (cap?.reason === 'KYB_REQUIRED') throw new HttpError(403, 'KYB_REQUIRED');
    if (cap?.reason === 'DEVICE_NOT_ELIGIBLE') throw new HttpError(409, 'DEVICE_NOT_ELIGIBLE');
    throw new HttpError(409, 'METHOD_UNAVAILABLE', undefined, { reason: cap?.reason });
  }
  if (body.method === 'MOBILE_MONEY') {
    const prov = PROVIDERS[body.providerId as ProviderId];
    if (!prov || !prov.available) throw new HttpError(409, 'METHOD_UNAVAILABLE', 'Provider not available');
    if (!/^\+254(7|1)\d{8}$/.test(body.customerPhone)) throw new HttpError(422, 'INVALID_PHONE');
  }

  const { value, replay } = idempotent(
    db,
    req,
    'payments',
    () => {
      const p = newPayment(db, s, body.method, body.amount, body.currency, body.branchId, body.description, now);
      if (body.method === 'MOBILE_MONEY') {
        const prov = PROVIDERS[body.providerId as ProviderId];
        p.provider = { id: prov.id, name: prov.name };
        p.customer.phoneMasked = body.customerPhone.replace(/^(\+254)(\d)\d{5}(\d{3})$/, '$1 $2•• ••• $3');
        p.expiresAt = iso(now + 3 * 60 * S);
        p.script = mobileMoneyScript(db.scenario, now, prov.name);
      } else if (body.method === 'QR') {
        p.provider = { id: 'mpesa-ke', name: 'M-Pesa' };
        p.expiresAt = iso(now + body.expiresInSeconds * S);
        p.qr = { payload: buildDemoQr({ merchantId: m.id, name: m.tradingName, city: m.city, amount: p.amount, reference: p.reference }), scheme: 'WELIPA' };
        p.status = 'AWAITING_CONFIRMATION';
        p.timeline.push({ status: 'AWAITING_CONFIRMATION', at: iso(now), source: 'WELIPA', note: 'Dynamic QR shown to the customer' });
        // Demo: a customer scans and pays after ~15 s, unless the scenario says otherwise.
        if (db.scenario === 'success' || db.scenario === 'duplicate_callback' || db.scenario === 'kyb_restricted') {
          p.script = [
            { atMs: now + 14 * S, source: 'PROVIDER', note: 'Customer scanned and paid. Verifying.', customer: { phoneMasked: '+254 7•• ••• 482' } },
            { atMs: now + 15.5 * S, status: 'SUCCESSFUL', source: 'WELIPA', note: 'Confirmation verified', verify: 'PROVIDER_CALLBACK', customer: { name: 'ESTHER N.' } },
          ];
        }
      } else {
        p.provider = { id: 'acq-demo', name: 'Visa / Mastercard' };
        p.softposSession = `sps_${rand()}${rand()}`;
        p.expiresAt = iso(now + 2 * 60 * S);
      }
      db.payments.unshift(p);
      logActivity(db, s, 'PAYMENT_REQUESTED', `${p.method} ${p.currency} ${p.amount}`, p.branchId, now);
      return { id: p.id, value: p };
    },
    (id) => db.payments.find((p) => p.id === id),
  );
  advance(db, value, now);
  return ok(publicPayment(value), replay ? 200 : 201);
});

route('GET', '/payments', (ctx) => {
  const { db, now } = ctx;
  const e = sess(ctx).employee;
  const q = ctx.req.query ?? {};
  let items = visiblePayments(db, e);
  const todayKey = today(now);
  const period = String(q.period ?? '');
  let from: string | null = null;
  let to: string | null = null;
  if (period === 'today') from = to = todayKey;
  else if (period === 'yesterday') from = to = addDays(todayKey, -1);
  else if (period === '7d') {
    from = addDays(todayKey, -6);
    to = todayKey;
  } else if (period === '30d') {
    from = addDays(todayKey, -29);
    to = todayKey;
  } else if (period === 'custom') {
    from = q.from ? String(q.from) : null;
    to = q.to ? String(q.to) : null;
  }
  if (from) items = items.filter((p) => dayOf(p) >= (from as string));
  if (to) items = items.filter((p) => dayOf(p) <= (to as string));
  const set = (v: unknown) => new Set(String(v).split(','));
  if (q.method) items = items.filter((p) => set(q.method).has(p.method));
  if (q.providerId) items = items.filter((p) => p.provider && set(q.providerId).has(p.provider.id));
  if (q.branchId) items = items.filter((p) => set(q.branchId).has(p.branchId));
  if (q.cashierId) items = items.filter((p) => set(q.cashierId).has(p.cashierId));
  if (q.status) items = items.filter((p) => set(q.status).has(p.status));
  if (q.settlementStatus) items = items.filter((p) => set(q.settlementStatus).has(p.settlementStatus));
  if (q.linkId) items = items.filter((p) => p.linkId === q.linkId);
  if (q.q) {
    const needle = String(q.q).toLowerCase().replace(/[\s,]/g, '');
    items = items.filter((p) =>
      [p.reference, p.providerReference ?? '', p.acquirerReference ?? '', p.customer.name ?? '', p.customer.phoneMasked ?? '', p.customer.cardLast4 ?? '', p.amount].some((v) => v.toLowerCase().replace(/[\s,]/g, '').includes(needle)),
    );
  }
  items = items.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const limit = Math.min(Number(q.limit ?? 30), 500);
  const start = q.cursor ? Number(q.cursor) : 0;
  const page = items.slice(start, start + limit);
  page.forEach((p) => advance(db, p, now));
  return ok({ items: page.map(publicPayment), nextCursor: start + limit < items.length ? String(start + limit) : null });
});

route('GET', '/payments/{id}', (ctx) => ok(publicPayment(findPayment(ctx, ctx.params[0] as string))));

route('POST', '/payments/{id}/requery', (ctx) => {
  const p = findPayment(ctx, ctx.params[0] as string);
  if (!PENDING_STATUSES.includes(p.status)) return ok(publicPayment(p));
  p.timeline.push({ status: p.status, at: iso(ctx.now), source: 'WELIPA', note: 'Status query sent to the provider' });
  // A status query surfaces a confirmation the provider already has but whose callback was lost.
  if (p.status === 'PENDING') {
    const idx = p.script.findIndex((st) => st.verify);
    if (idx > 0) {
      for (let i = 0; i <= idx; i++) {
        const st = p.script[i];
        if (st) st.atMs = Math.min(st.atMs, ctx.now + (i === idx ? 1 : 0));
      }
    }
  }
  advance(ctx.db, p, ctx.now);
  return ok(publicPayment(p));
});

route('POST', '/payments/{id}/cancel', (ctx) => {
  const p = findPayment(ctx, ctx.params[0] as string);
  if (p.method === 'MOBILE_MONEY' || !['INITIATED', 'AWAITING_CONFIRMATION'].includes(p.status) || p.script.some((st) => st.verify && st.atMs <= ctx.now + 2 * S && p.status !== 'INITIATED')) {
    throw new HttpError(409, 'NOT_CANCELLABLE');
  }
  p.script = [];
  p.status = 'CANCELLED';
  p.settlementStatus = 'NOT_APPLICABLE';
  p.timeline.push({ status: 'CANCELLED', at: iso(ctx.now), source: 'CASHIER', note: 'Cancelled at the till' });
  p.updatedAt = iso(ctx.now);
  return ok(publicPayment(p));
});

route('POST', '/payments/{id}/softpos-result', (ctx) => {
  const { db, now } = ctx;
  const p = findPayment(ctx, ctx.params[0] as string);
  const body = parse(SoftPosResultSchema, ctx.req.body);
  if (p.method !== 'CARD_SOFTPOS') throw new HttpError(422, 'VALIDATION');
  if (p.status !== 'INITIATED') return ok(publicPayment(p)); // repeated submission: no second charge
  if (p.expiresAt && Date.parse(p.expiresAt) < now) throw new HttpError(409, 'PAYMENT_EXPIRED');
  // Demo token: "demo-sdk.<scheme>.<last4>". A real token is opaque and verified with the acquirer.
  const [, scheme, last4] = body.sdkResultToken.split('.');
  const cardScheme = scheme === 'VISA' || scheme === 'MASTERCARD' ? scheme : 'OTHER';
  p.script = [
    { atMs: now, status: 'PROCESSING', source: 'ACQUIRER', note: 'Card read by the certified SoftPOS kernel. Authorisation requested.', customer: { cardScheme, cardLast4: /^\d{4}$/.test(last4 ?? '') ? (last4 as string) : null } },
    db.scenario === 'card_declined'
      ? { atMs: now + 2.5 * S, status: 'FAILED', source: 'ACQUIRER', note: 'Declined by the card issuer', fail: { code: 'CARD_DECLINED', reason: 'The card issuer declined the payment. Ask for another card or payment method.' } }
      : { atMs: now + 2.5 * S, status: 'SUCCESSFUL', source: 'WELIPA', note: 'Acquirer approval verified', verify: 'ACQUIRER_RESPONSE' },
  ];
  p.softposSession = null;
  advance(db, p, now);
  return ok(publicPayment(p));
});

route('POST', '/payments/{id}/refunds', (ctx) => {
  const { db, now, req } = ctx;
  const s = sess(ctx);
  need(ctx, 'ISSUE_REFUNDS');
  const p = findPayment(ctx, ctx.params[0] as string);
  const body = parse(RefundRequestSchema, req.body);
  const { value } = idempotent(
    db,
    req,
    `refunds:${p.id}`,
    () => {
      if (!['SUCCESSFUL', 'PARTIALLY_REFUNDED'].includes(p.status)) throw new HttpError(409, 'REFUND_NOT_ALLOWED', 'Only completed payments can be refunded.');
      const inFlight = p.refunds.filter((r) => r.status === 'PROCESSING' || r.status === 'REQUESTED').reduce((a, r) => a.plus(r.amount), new Decimal(0));
      const remaining = new Decimal(p.amount).minus(p.refundedAmount).minus(inFlight);
      const amount = new Decimal(body.amount);
      if (amount.lte(0) || amount.gt(remaining)) throw new HttpError(422, 'REFUND_EXCEEDS_AMOUNT', undefined, { remaining: remaining.toFixed() });
      const r = { id: nextId(db, 'r-'), paymentId: p.id, amount: amount.toFixed(), currency: p.currency, reason: body.reason, status: 'PROCESSING' as const, requestedBy: s.employee.id, providerReference: null, createdAt: iso(now), completedAt: null };
      p.refunds.push(r);
      p.refundDue[r.id] = now + 6 * S;
      p.live = true;
      p.timeline.push({ status: p.status, at: iso(now), source: 'CASHIER', note: `Refund of ${p.currency} ${r.amount} requested` });
      logActivity(db, s, 'REFUND_REQUESTED', `${p.reference} · ${p.currency} ${r.amount}`, p.branchId, now);
      return { id: r.id, value: r };
    },
    (id) => p.refunds.find((r) => r.id === id),
  );
  return ok(value, 201);
});

// ---------- QR and links ----------

route('GET', '/branches/{id}/qr', (ctx) => {
  const e = need(ctx, 'ACCEPT_PAYMENTS', 'MANAGE_BRANCHES');
  const m = merchantOf(ctx.db);
  const b = ctx.db.branches.find((x) => x.id === ctx.params[0]);
  if (!b || !branchAllowed(e, b.id)) throw new HttpError(404, 'NOT_FOUND');
  return ok({ branchId: b.id, merchantName: `${m.tradingName} · ${b.name}`, tillLabel: b.tillLabel, payload: buildDemoQr({ merchantId: `${m.id}:${b.id}`, name: m.tradingName, city: b.city }), scheme: 'WELIPA', sandbox: true });
});

route('GET', '/payment-links', (ctx) => {
  const e = need(ctx, 'MANAGE_PAYMENT_LINKS', 'VIEW_ALL_TRANSACTIONS');
  const status = ctx.req.query?.status;
  return ok(ctx.db.links.filter((l) => branchAllowed(e, l.branchId) && (!status || l.status === status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
});

route('GET', '/payment-links/{id}', (ctx) => {
  const e = need(ctx, 'MANAGE_PAYMENT_LINKS', 'VIEW_ALL_TRANSACTIONS');
  const l = ctx.db.links.find((x) => x.id === ctx.params[0] && branchAllowed(e, x.branchId));
  if (!l) throw new HttpError(404, 'NOT_FOUND');
  return ok(l);
});

route('POST', '/payment-links', (ctx) => {
  const { db, now, req } = ctx;
  const s = sess(ctx);
  need(ctx, 'MANAGE_PAYMENT_LINKS');
  const m = merchantOf(db);
  const body = parse(CreatePaymentLinkRequestSchema, req.body);
  if (!branchAllowed(s.employee, body.branchId)) throw new HttpError(403, 'FORBIDDEN');
  const cap = capabilitiesFor(db, s, body.branchId).methods.find((x) => x.method === 'PAYMENT_LINK');
  if (!cap?.available) throw new HttpError(cap?.reason === 'KYB_REQUIRED' ? 403 : 409, cap?.reason === 'KYB_REQUIRED' ? 'KYB_REQUIRED' : 'METHOD_UNAVAILABLE');
  const amount = new Decimal(body.amount);
  if (amount.lt(LIMITS.minAmount) || amount.gt(LIMITS.maxAmount)) throw new HttpError(422, 'LIMIT_EXCEEDED', undefined, LIMITS);
  if (body.currency !== m.currency) throw new HttpError(422, 'VALIDATION');
  const { value } = idempotent(
    db,
    req,
    'links',
    () => {
      const id = `l-${rand().slice(0, 6)}`;
      const link = {
        id,
        url: `https://pay.welipa.example/l/${id.slice(2)}`,
        amount: amount.toFixed(),
        currency: body.currency,
        description: body.description,
        branchId: body.branchId,
        customerName: body.customerName,
        customerPhoneMasked: body.customerPhone ? body.customerPhone.replace(/^(\+\d{3})(\d)\d{5}(\d{3})$/, '$1 $2•• ••• $3') : null,
        status: 'ACTIVE' as const,
        expiresAt: iso(now + body.expiresInHours * 3600 * S),
        createdAt: iso(now),
        createdBy: s.employee.id,
        paidAt: null,
        paymentIds: [],
        allowedMethods: ['MOBILE_MONEY', 'CARD_SOFTPOS'] as PaymentMethod[],
        sandbox: true,
      };
      db.links.unshift(link);
      logActivity(db, s, 'LINK_CREATED', body.description, body.branchId, now);
      return { id, value: link };
    },
    (id) => db.links.find((l) => l.id === id),
  );
  return ok(value, 201);
});

route('POST', '/payment-links/{id}/cancel', (ctx) => {
  const e = need(ctx, 'MANAGE_PAYMENT_LINKS');
  const l = ctx.db.links.find((x) => x.id === ctx.params[0] && branchAllowed(e, x.branchId));
  if (!l) throw new HttpError(404, 'NOT_FOUND');
  if (l.status !== 'ACTIVE') throw new HttpError(409, 'LINK_INACTIVE');
  l.status = 'CANCELLED';
  return ok(l);
});

// ---------- Branches, team, devices ----------

route('GET', '/branches', (ctx) => {
  merchantOf(ctx.db);
  return ok(visibleBranches(ctx.db, sess(ctx).employee));
});

route('GET', '/branches/{id}', (ctx) => {
  const b = visibleBranches(ctx.db, sess(ctx).employee).find((x) => x.id === ctx.params[0]);
  if (!b) throw new HttpError(404, 'NOT_FOUND');
  return ok(b);
});

route('POST', '/branches', (ctx) => {
  const s = sess(ctx);
  need(ctx, 'MANAGE_BRANCHES');
  const m = merchantOf(ctx.db);
  const body = parse(BranchInputSchema, ctx.req.body);
  const b: Branch = { id: `b-${rand()}`, ...body, country: m.country, tillLabel: null, createdAt: iso(ctx.now) };
  ctx.db.branches.push(b);
  logActivity(ctx.db, s, 'BRANCH_UPDATED', `Created ${b.name}`, b.id, ctx.now);
  return ok(b, 201);
});

route('PUT', '/branches/{id}', (ctx) => {
  const s = sess(ctx);
  need(ctx, 'MANAGE_BRANCHES');
  const b = ctx.db.branches.find((x) => x.id === ctx.params[0]);
  if (!b) throw new HttpError(404, 'NOT_FOUND');
  Object.assign(b, parse(BranchInputSchema, ctx.req.body));
  logActivity(ctx.db, s, 'BRANCH_UPDATED', `Updated ${b.name}`, b.id, ctx.now);
  return ok(b);
});

route('GET', '/employees', (ctx) => {
  need(ctx, 'MANAGE_TEAM');
  return ok(ctx.db.employees.filter((e) => e.status !== 'REMOVED'));
});

route('GET', '/employees/{id}', (ctx) => {
  need(ctx, 'MANAGE_TEAM');
  const e = ctx.db.employees.find((x) => x.id === ctx.params[0]);
  if (!e) throw new HttpError(404, 'NOT_FOUND');
  return ok(e);
});

route('POST', '/employees', (ctx) => {
  const s = sess(ctx);
  need(ctx, 'MANAGE_TEAM');
  const body = parse(InviteEmployeeRequestSchema, ctx.req.body);
  if (ctx.db.employees.some((e) => e.phone === body.phone && e.status !== 'REMOVED')) throw new HttpError(409, 'CONFLICT', 'Someone on your team already uses this number.');
  const wide = BUSINESS_WIDE_ROLES.includes(body.role);
  if (!wide && body.branchIds.length === 0) throw new HttpError(422, 'VALIDATION', 'Choose at least one branch');
  const e: Employee = { id: `e-${rand()}`, ...body, branchIds: wide ? [] : body.branchIds, status: 'INVITED', permissions: ROLE_PERMISSIONS[body.role], deviceIds: [], invitedAt: iso(ctx.now), lastActiveAt: null };
  ctx.db.employees.push(e);
  logActivity(ctx.db, s, 'TEAM_UPDATED', `Invited ${e.firstName} ${e.lastName}`, null, ctx.now);
  ctx.db.notifications.unshift({ id: nextId(ctx.db, 'n-'), kind: 'TEAM', title: 'Invitation sent', body: `${e.firstName} ${e.lastName} will get an SMS to join as ${e.role.replace('_', ' ').toLowerCase()}.`, at: iso(ctx.now), read: false, target: { type: 'employee', id: e.id } });
  return ok(e, 201);
});

route('PATCH', '/employees/{id}', (ctx) => {
  const s = sess(ctx);
  need(ctx, 'MANAGE_TEAM');
  const e = ctx.db.employees.find((x) => x.id === ctx.params[0]);
  if (!e) throw new HttpError(404, 'NOT_FOUND');
  if (e.role === 'OWNER') throw new HttpError(403, 'FORBIDDEN', 'The owner cannot be changed here.');
  if (e.id === s.employee.id) throw new HttpError(403, 'FORBIDDEN', 'You cannot change your own access.');
  const body = parse(UpdateEmployeeRequestSchema, ctx.req.body);
  if (body.role) {
    e.role = body.role;
    e.permissions = ROLE_PERMISSIONS[body.role];
    if (BUSINESS_WIDE_ROLES.includes(body.role)) e.branchIds = [];
  }
  if (body.branchIds && !BUSINESS_WIDE_ROLES.includes(e.role)) e.branchIds = body.branchIds;
  if (body.status) {
    e.status = body.status;
    if (body.status !== 'ACTIVE') {
      for (const [sid, rec] of Object.entries(ctx.db.sessions)) if (rec.employeeId === e.id) delete ctx.db.sessions[sid];
    }
  }
  logActivity(ctx.db, s, 'TEAM_UPDATED', `Updated ${e.firstName} ${e.lastName}`, null, ctx.now);
  return ok(e);
});

route('GET', '/activity', (ctx) => {
  need(ctx, 'MANAGE_TEAM');
  const q = ctx.req.query ?? {};
  return ok(ctx.db.activity.filter((a) => (!q.employeeId || a.employeeId === q.employeeId) && (!q.branchId || a.branchId === q.branchId)).slice(0, 100));
});

route('GET', '/devices', (ctx) => {
  const s = sess(ctx);
  const e = s.employee;
  const list = can(e.permissions, 'MANAGE_DEVICES') ? ctx.db.devices.filter((d) => isBusinessWide(e) || d.id === s.deviceId || (d.branchId && e.branchIds.includes(d.branchId))) : ctx.db.devices.filter((d) => d.id === s.deviceId);
  return ok(list.map((d) => ({ ...d, current: d.id === s.deviceId })));
});

route('PATCH', '/devices/{id}', (ctx) => {
  need(ctx, 'MANAGE_DEVICES');
  const d = ctx.db.devices.find((x) => x.id === ctx.params[0]);
  if (!d) throw new HttpError(404, 'NOT_FOUND');
  const body = (ctx.req.body ?? {}) as { branchId?: string | null; assignedEmployeeId?: string | null };
  if (body.branchId !== undefined) d.branchId = body.branchId;
  if (body.assignedEmployeeId !== undefined) d.assignedEmployeeId = body.assignedEmployeeId;
  return ok({ ...d, current: d.id === sess(ctx).deviceId });
});

route('POST', '/devices/{id}/softpos', (ctx) => {
  const s = sess(ctx);
  const d = ctx.db.devices.find((x) => x.id === ctx.params[0]);
  if (!d) throw new HttpError(404, 'NOT_FOUND');
  if (d.id !== s.deviceId) need(ctx, 'MANAGE_DEVICES');
  const attestation = String((ctx.req.body as { attestation?: string } | undefined)?.attestation ?? '');
  if (!attestation.startsWith('demo-attestation.eligible')) {
    d.softpos = 'NOT_ELIGIBLE';
    d.softposReason = 'The SoftPOS partner could not verify this device’s security.';
    throw new HttpError(422, 'DEVICE_NOT_ELIGIBLE');
  }
  d.softpos = 'ACTIVE';
  d.softposReason = null;
  logActivity(ctx.db, s, 'DEVICE_REGISTERED', `Tap to Pay activated on ${d.name}`, d.branchId, ctx.now);
  return ok({ ...d, current: d.id === s.deviceId });
});

// ---------- Dashboard and reports ----------

route('GET', '/dashboard', (ctx) => {
  const { db, now } = ctx;
  const e = sess(ctx).employee;
  const m = merchantOf(db);
  const bq = ctx.req.query?.branchId;
  const branchId = typeof bq === 'string' && branchAllowed(e, bq) ? bq : null;
  const all = visiblePayments(db, e).filter((p) => !branchId || p.branchId === branchId);
  const todayKey = today(now);
  const todays = all.filter((p) => dayOf(p) === todayKey);
  const sales = todays.filter(isSale);
  const pendingP = todays.filter((p) => PENDING_STATUSES.includes(p.status));
  const refundsToday = all.flatMap((p) => p.refunds).filter((r) => r.status === 'COMPLETED' && r.completedAt && businessDayKey(r.completedAt, OFFSET) === todayKey);
  const awaiting = all.filter((p) => isSale(p) && ['UNSETTLED', 'PENDING', 'PROCESSING'].includes(p.settlementStatus));
  // Settlement figures are only for roles that may see settlements; others get zero, not a leak.
  const awaitingNet = can(e.permissions, 'VIEW_SETTLEMENTS') ? awaiting.reduce((a, p) => a.plus(p.net ?? '0').minus(p.refundedAmount), new Decimal(0)) : new Decimal(0);
  const lastSettled = can(e.permissions, 'VIEW_SETTLEMENTS') ? db.settlements.find((st) => st.status === 'SETTLED') : undefined;
  const inRange = (fromKey: string) => all.filter((p) => isSale(p) && dayOf(p) >= fromKey);
  const week = inRange(addDays(todayKey, -6));
  const month = inRange(addDays(todayKey, -29));
  const daily = dayRange(addDays(todayKey, -6), todayKey).map((k) => {
    const ps = all.filter((p) => isSale(p) && dayOf(p) === k);
    return { date: k, gross: sumAmounts(ps.map((p) => p.amount)), count: ps.length };
  });
  return ok({
    currency: m.currency,
    branchId,
    asOf: iso(now),
    today: {
      grossSales: sumAmounts(sales.map((p) => p.amount)),
      transactions: todays.length,
      successful: sales.length,
      pending: pendingP.length,
      pendingAmount: sumAmounts(pendingP.map((p) => p.amount)),
      failed: todays.filter((p) => FAILED_STATUSES.includes(p.status)).length,
      failedAmount: sumAmounts(todays.filter((p) => FAILED_STATUSES.includes(p.status)).map((p) => p.amount)),
      refunds: sumAmounts(refundsToday.map((r) => r.amount)),
      refundCount: refundsToday.length,
    },
    awaitingSettlement: awaitingNet.toFixed(2),
    lastSettlement: lastSettled ? { amount: lastSettled.net, settledAt: lastSettled.settledAt ?? lastSettled.expectedAt, destination: `${lastSettled.destination.institution} ${lastSettled.destination.accountMasked}` } : null,
    week: { gross: sumAmounts(week.map((p) => p.amount)), count: week.length },
    month: { gross: sumAmounts(month.map((p) => p.amount)), count: month.length },
    daily,
    byMethod: groupTotals(sales, (p) => p.method, (k) => k),
  });
});

route('GET', '/reports/sales', (ctx) => {
  const { db } = ctx;
  const e = need(ctx, 'VIEW_REPORTS');
  const m = merchantOf(db);
  const q = ctx.req.query ?? {};
  const from = String(q.from ?? '');
  const to = String(q.to ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new HttpError(422, 'VALIDATION');
  const bq = typeof q.branchId === 'string' ? q.branchId : null;
  if (bq && !branchAllowed(e, bq)) throw new HttpError(403, 'FORBIDDEN');
  const scope = visiblePayments(db, e).filter((p) => !bq || p.branchId === bq);
  const days = dayRange(from, to);
  const items = scope.filter((p) => dayOf(p) >= from && dayOf(p) <= to);
  const sales = items.filter(isSale);
  const prevFrom = addDays(from, -days.length);
  const prevTo = addDays(from, -1);
  // Compare only against a period the records fully cover; a partial period would overstate growth.
  const earliest = scope.reduce<string | null>((min, p) => (min === null || dayOf(p) < min ? dayOf(p) : min), null);
  const covered = earliest !== null && earliest <= prevFrom;
  const prev = covered ? scope.filter((p) => isSale(p) && dayOf(p) >= prevFrom && dayOf(p) <= prevTo) : [];
  const gross = sumAmounts(sales.map((p) => p.amount));
  const fees = sumAmounts(sales.map((p) => p.fee));
  const refunds = sumAmounts(sales.map((p) => p.refundedAmount));
  const net = new Decimal(gross).minus(fees).minus(refunds).toFixed(2);
  const branchName = (id: string) => db.branches.find((b) => b.id === id)?.name ?? id;
  const empName = (id: string) => {
    const x = db.employees.find((y) => y.id === id);
    return x ? `${x.firstName} ${x.lastName}` : id;
  };
  return ok({
    currency: m.currency,
    from,
    to,
    totals: { gross, fees, refunds, net, count: sales.length, average: sales.length ? new Decimal(gross).div(sales.length).toFixed(2) : '0' },
    previous: { gross: sumAmounts(prev.map((p) => p.amount)), count: prev.length },
    series: days.map((k) => {
      const ps = sales.filter((p) => dayOf(p) === k);
      return { date: k, gross: sumAmounts(ps.map((p) => p.amount)), count: ps.length };
    }),
    byBranch: groupTotals(sales, (p) => p.branchId, branchName),
    byCashier: groupTotals(sales, (p) => p.cashierId, empName),
    byMethod: groupTotals(sales, (p) => p.method, (k) => k),
    byProvider: groupTotals(sales, (p) => p.provider?.id ?? 'other', (k) => (k === 'acq-demo' ? 'Visa / Mastercard' : (PROVIDERS[k as ProviderId]?.name ?? k))),
    refunds: { count: sales.filter((p) => p.refundedAmount !== '0').length, amount: refunds },
    settlements: can(e.permissions, 'VIEW_SETTLEMENTS') ? days.map((k) => ({ date: k, net: db.settlements.find((st) => st.status === 'SETTLED' && st.settledAt && businessDayKey(st.settledAt, OFFSET) === k)?.net ?? '0' })) : [],
  });
});

// ---------- Settlements ----------

route('GET', '/settlements/summary', (ctx) => {
  const { db, now } = ctx;
  need(ctx, 'VIEW_SETTLEMENTS');
  const m = merchantOf(db);
  const unsettled = db.payments.filter((p) => SALE_STATUSES.includes(p.status) && p.settlementStatus === 'UNSETTLED');
  const sumNet = (st: string) => sumAmounts(db.settlements.filter((x) => x.status === st).map((x) => x.net));
  const cutoff = now - 30 * 24 * 3600 * S;
  const next = db.settlements.filter((x) => x.status === 'PENDING' || x.status === 'PROCESSING').map((x) => x.expectedAt).sort()[0];
  return ok({
    currency: m.currency,
    unsettled: unsettled.reduce((a, p) => a.plus(p.net ?? '0').minus(p.refundedAmount), new Decimal(0)).toFixed(2),
    pending: sumNet('PENDING'),
    processing: sumNet('PROCESSING'),
    settledLast30: sumAmounts(db.settlements.filter((x) => x.status === 'SETTLED' && x.settledAt && Date.parse(x.settledAt) >= cutoff).map((x) => x.net)),
    onHold: sumNet('ON_HOLD'),
    nextExpectedAt: next ?? iso(Date.parse(`${addDays(today(now), 1)}T07:00:00Z`)),
  });
});

route('GET', '/settlements', (ctx) => {
  need(ctx, 'VIEW_SETTLEMENTS');
  const q = ctx.req.query ?? {};
  const start = q.cursor ? Number(q.cursor) : 0;
  const items = ctx.db.settlements.slice(start, start + 20);
  return ok({ items, nextCursor: start + 20 < ctx.db.settlements.length ? String(start + 20) : null });
});

route('GET', '/settlements/{id}', (ctx) => {
  need(ctx, 'VIEW_SETTLEMENTS');
  const st = ctx.db.settlements.find((x) => x.id === ctx.params[0]);
  if (!st) throw new HttpError(404, 'NOT_FOUND');
  return ok(st);
});

route('GET', '/settlement-accounts', (ctx) => {
  need(ctx, 'VIEW_SETTLEMENTS', 'MANAGE_SETTLEMENT_ACCOUNTS');
  return ok(ctx.db.settlementAccounts);
});

route('POST', '/settlement-accounts', (ctx) => {
  const s = sess(ctx);
  need(ctx, 'MANAGE_SETTLEMENT_ACCOUNTS');
  const body = parse(AddSettlementAccountRequestSchema, ctx.req.body);
  const digits = body.accountNumber.replace(/\D/g, '');
  const acct = { id: `sa-${rand()}`, kind: body.kind, institution: body.institution, accountName: body.accountName, accountMasked: `•••• ${digits.slice(-4)}`, primary: false, status: 'PENDING_VERIFICATION' as const, schedule: 'DAILY' as const, createdAt: iso(ctx.now) };
  ctx.db.settlementAccounts.push(acct);
  logActivity(ctx.db, s, 'SETTLEMENT_ACCOUNT_CHANGED', `Added ${acct.institution} ${acct.accountMasked}`, null, ctx.now);
  ctx.db.notifications.unshift({ id: nextId(ctx.db, 'n-'), kind: 'SECURITY', title: 'Settlement account added', body: `${acct.institution} ${acct.accountMasked} was added and is being verified. If this wasn’t you, contact Welipa support now.`, at: iso(ctx.now), read: false, target: null });
  return ok(acct, 201);
});

route('POST', '/settlement-accounts/{id}/primary', (ctx) => {
  const s = sess(ctx);
  need(ctx, 'MANAGE_SETTLEMENT_ACCOUNTS');
  const acct = ctx.db.settlementAccounts.find((x) => x.id === ctx.params[0]);
  if (!acct) throw new HttpError(404, 'NOT_FOUND');
  if (acct.status !== 'VERIFIED') throw new HttpError(409, 'CONFLICT', 'Only verified accounts can receive settlements.');
  ctx.db.settlementAccounts.forEach((a) => (a.primary = a.id === acct.id));
  logActivity(ctx.db, s, 'SETTLEMENT_ACCOUNT_CHANGED', `Primary set to ${acct.institution} ${acct.accountMasked}`, null, ctx.now);
  return ok(acct);
});

// ---------- Reconciliation ----------

route('GET', '/reconciliation/summary', (ctx) => {
  const { db, now } = ctx;
  need(ctx, 'RECONCILE');
  const from = addDays(today(now), -29);
  const scope = db.payments.filter((p) => dayOf(p) >= from);
  const ex = db.exceptions;
  const types = Array.from(new Set(ex.filter((x) => x.status !== 'RESOLVED').map((x) => x.type)));
  const exPayments = new Set(ex.filter((x) => x.status !== 'RESOLVED' && x.paymentId).map((x) => x.paymentId));
  return ok({
    from,
    to: today(now),
    lastRunAt: iso(now - 40 * 60 * S),
    totalRecords: scope.length,
    matched: scope.filter((p) => !exPayments.has(p.id)).length,
    exceptions: ex.length,
    open: ex.filter((x) => x.status === 'OPEN').length,
    investigating: ex.filter((x) => x.status === 'INVESTIGATING').length,
    resolved: ex.filter((x) => x.status === 'RESOLVED').length,
    byType: types.map((t) => ({ type: t, count: ex.filter((x) => x.type === t && x.status !== 'RESOLVED').length })),
    sources: [
      { source: 'WELIPA', name: 'Welipa ledger', records: scope.length, lastImportAt: iso(now - 40 * 60 * S) },
      { source: 'PROVIDER', name: 'M-Pesa statement', records: scope.filter((p) => p.provider?.id === 'mpesa-ke').length, lastImportAt: iso(now - 60 * 60 * S) },
      { source: 'PROVIDER', name: 'Airtel Money statement', records: scope.filter((p) => p.provider?.id === 'airtel-ke').length, lastImportAt: iso(now - 3 * 60 * 60 * S) },
      { source: 'ACQUIRER', name: 'Card acquirer report', records: scope.filter((p) => p.method === 'CARD_SOFTPOS').length, lastImportAt: iso(now - 8 * 60 * 60 * S) },
      { source: 'SETTLEMENT', name: 'Bank settlement credits', records: db.settlements.filter((x) => x.status === 'SETTLED').length, lastImportAt: iso(now - 12 * 60 * 60 * S) },
    ],
  });
});

route('GET', '/reconciliation/exceptions', (ctx) => {
  need(ctx, 'RECONCILE');
  const q = ctx.req.query ?? {};
  let items = ctx.db.exceptions.slice();
  if (q.status) items = items.filter((x) => x.status === q.status);
  if (q.type) items = items.filter((x) => x.type === q.type);
  if (q.q) {
    const n = String(q.q).toLowerCase();
    items = items.filter((x) => [x.summary, x.welipaRecord?.reference ?? '', x.externalRecord?.reference ?? ''].some((v) => v.toLowerCase().includes(n)));
  }
  return ok(items.sort((a, b) => b.detectedAt.localeCompare(a.detectedAt)));
});

route('GET', '/reconciliation/exceptions/{id}', (ctx) => {
  need(ctx, 'RECONCILE');
  const x = ctx.db.exceptions.find((y) => y.id === ctx.params[0]);
  if (!x) throw new HttpError(404, 'NOT_FOUND');
  return ok(x);
});

route('POST', '/reconciliation/exceptions/{id}/actions', (ctx) => {
  const s = sess(ctx);
  need(ctx, 'RECONCILE');
  const x = ctx.db.exceptions.find((y) => y.id === ctx.params[0]);
  if (!x) throw new HttpError(404, 'NOT_FOUND');
  const body = parse(ReconActionRequestSchema, ctx.req.body);
  const actor = `${s.employee.firstName} ${s.employee.lastName}`;
  const at = iso(ctx.now);
  // Append-only: payment and settlement records are never modified from here.
  if (body.action === 'NOTE') x.audit.push({ at, actor, action: 'NOTE', note: body.note });
  if (body.action === 'INVESTIGATE') {
    if (x.status === 'RESOLVED') throw new HttpError(409, 'CONFLICT');
    x.status = 'INVESTIGATING';
    x.audit.push({ at, actor, action: 'STATUS_CHANGED', note: body.note ?? 'Marked as investigating' });
  }
  if (body.action === 'RESOLVE') {
    if (x.status === 'RESOLVED') throw new HttpError(409, 'CONFLICT');
    x.status = 'RESOLVED';
    x.resolution = { code: body.code, note: body.note, by: actor, at };
    x.audit.push({ at, actor, action: 'RESOLVED', note: body.note });
  }
  if (body.action === 'REOPEN') {
    if (x.status !== 'RESOLVED') throw new HttpError(409, 'CONFLICT');
    x.status = 'OPEN';
    x.resolution = null;
    x.audit.push({ at, actor, action: 'REOPENED', note: body.note });
  }
  logActivity(ctx.db, s, 'RECON_NOTE', `${body.action} · ${x.type}`, x.branchId, ctx.now);
  return ok(x);
});

// ---------- Notifications ----------

route('GET', '/notifications', (ctx) => ok(ctx.db.notifications.slice(0, 100)));
route('POST', '/notifications/{id}/read', (ctx) => {
  const n = ctx.db.notifications.find((x) => x.id === ctx.params[0]);
  if (n) n.read = true;
  return ok({});
});
route('POST', '/notifications/read-all', (ctx) => {
  ctx.db.notifications.forEach((n) => (n.read = true));
  return ok({});
});
route('GET', '/me/notification-settings', (ctx) => ok(ctx.db.notificationSettings));
route('PATCH', '/me/notification-settings', (ctx) => {
  const body = (ctx.req.body ?? {}) as Partial<MockDb['notificationSettings']>;
  ctx.db.notificationSettings = { ...ctx.db.notificationSettings, ...body, security: true };
  return ok(ctx.db.notificationSettings);
});

// ---------- Dispatcher ----------

function authenticate(db: MockDb, req: TransportRequest, now: number): Session {
  if (db.scenario === 'session_expired') throw new HttpError(401, 'SESSION_EXPIRED');
  const auth = req.headers?.Authorization ?? '';
  const m = /^Bearer mock-at\.([^.]+)\.(\d+)$/.exec(auth);
  const sid = m?.[1] ?? '';
  const rec = db.sessions[sid];
  if (!m || !rec) throw new HttpError(401, 'UNAUTHORIZED');
  if (Number(m[2]) < now) throw new HttpError(401, 'SESSION_EXPIRED');
  const employee = db.employees.find((e) => e.id === rec.employeeId);
  if (!employee || employee.status !== 'ACTIVE') throw new HttpError(401, 'UNAUTHORIZED');
  return { sid, employee, deviceId: rec.deviceId, activeBranchId: rec.activeBranchId };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createMockTransport(opts: MockOptions = {}): Transport {
  const [minL, maxL] = opts.latency ?? [250, 900];
  const clock = opts.now ?? Date.now;
  return async (req) => {
    const db = await loadDb();
    if (maxL > 0) await sleep(minL + Math.random() * (maxL - minL));
    if (db.scenario === 'offline') throw new ApiError('OFFLINE');
    const now = clock();
    try {
      tick(db, now);
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.pattern.exec(req.path);
        if (!m) continue;
        const session = r.auth ? authenticate(db, req, now) : null;
        const res = await r.handler({ db, now, req, params: m.slice(1).map(decodeURIComponent), session });
        scheduleSave();
        return res;
      }
      throw new HttpError(404, 'NOT_FOUND', `No mock route for ${req.method} ${req.path}`);
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: { code: e.code, message: e.message, details: e.details } } };
      throw e;
    }
  };
}

/** Dev tools only: what a payment looks like internally (for the "simulate" helpers). */
export function _internal() {
  return { newPayment, mobileMoneyScript };
}

export type { Payment };
