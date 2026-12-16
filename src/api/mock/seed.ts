import { Decimal } from 'decimal.js';

import { ROLE_PERMISSIONS } from '@/domain/roles';
import { addDays } from '@/lib/dates';

import type { Branch, Device, Employee, Kyb, Merchant, PaymentMethod, PaymentStatus, ReconException, Settlement } from '../schemas';
import type { MockDb, MockPayment } from './db';
import { dayOf, dayStart, OFFSET, settlementTotals, today } from './engine';
import { feeFor, FIRST_NAMES, LAST_INITIALS, netFor, PROVIDERS } from './fixtures';
import type { Scenario } from './scenarios';

/** Deterministic PRNG so the demo looks the same on every reset. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (ms: number) => new Date(ms).toISOString();
const H = 3_600_000;
const M = 60_000;

export const DEMO_OWNER_PHONE = '+254712345678';

function employee(id: string, firstName: string, lastName: string, phone: string, role: Employee['role'], branchIds: string[], status: Employee['status'], invitedAt: number, lastActive: number | null, deviceIds: string[] = []): Employee {
  return { id, firstName, lastName, phone, email: null, role, branchIds, status, permissions: ROLE_PERMISSIONS[role], deviceIds, invitedAt: iso(invitedAt), lastActiveAt: lastActive ? iso(lastActive) : null };
}

const emptyKyb = (): Kyb => ({
  status: 'UNVERIFIED',
  documents: (['CERTIFICATE_OF_INCORPORATION', 'BUSINESS_PERMIT', 'TAX_CERTIFICATE', 'OWNER_ID', 'PROOF_OF_ADDRESS'] as const).map((type) => ({ type, status: 'MISSING', note: null, submittedAt: null })),
  requests: [],
  submittedAt: null,
  reviewedAt: null,
});

function baseDb(scenario: Scenario, now: number): MockDb {
  return {
    version: 1,
    scenario,
    seededAt: now,
    merchant: null,
    kyb: emptyKyb(),
    branches: [],
    employees: [],
    devices: [],
    activity: [],
    sessions: {},
    payments: [],
    idempotency: {},
    links: [],
    settlements: [],
    settlementAccounts: [],
    exceptions: [],
    notifications: [],
    notificationSettings: { pushEnabled: true, paymentSuccess: true, paymentFailed: true, settlements: true, reconciliation: true, team: true, security: true },
    challenges: {},
    counter: 1000,
  };
}

/** A new business owner who has not set up their business yet. */
export function buildEmptySeed(now: number, scenario: Scenario, ownerPhone: string): MockDb {
  const db = baseDb(scenario, now);
  db.employees.push(employee('e-owner', '', '', ownerPhone, 'OWNER', [], 'ACTIVE', now, now));
  return db;
}

export function buildSeed(kind: 'seeded' | 'empty', now: number, scenario: Scenario): MockDb {
  if (kind === 'empty') return buildEmptySeed(now, scenario, DEMO_OWNER_PHONE);
  const rnd = mulberry32(20261216);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
  const db = baseDb(scenario, now);
  const todayKey = today(now);
  const start = now - 120 * 24 * H;

  const merchant: Merchant = {
    id: 'm-savanna',
    legalName: 'Savanna Fresh Mart Limited',
    tradingName: 'Savanna Fresh Mart',
    registrationNumber: 'PVT-AAB1234XYZ',
    taxId: 'P051234567X',
    category: 'SUPERMARKET',
    country: 'KE',
    currency: 'KES',
    timeZone: 'Africa/Nairobi',
    address: 'Mpaka Road, Westlands',
    city: 'Nairobi',
    contactPhone: DEMO_OWNER_PHONE,
    contactEmail: 'accounts@savannafresh.example',
    ownerName: 'Wanjiru Kamau',
    kybStatus: scenario === 'kyb_restricted' ? 'RESTRICTED' : 'VERIFIED',
    kybNote: scenario === 'kyb_restricted' ? 'Card acceptance and payment links are paused while we review an updated business permit.' : null,
    createdAt: iso(start),
  };
  db.merchant = merchant;
  db.kyb = {
    status: merchant.kybStatus,
    documents: emptyKyb().documents.map((d) => ({ ...d, status: 'ACCEPTED' as const, submittedAt: iso(start + 2 * H) })),
    requests: [],
    submittedAt: iso(start + 2 * H),
    reviewedAt: iso(start + 50 * H),
  };

  const branches: Branch[] = [
    { id: 'b-westlands', name: 'Westlands', address: 'Mpaka Road, Westlands', city: 'Nairobi', country: 'KE', phone: '+254 712 345 678', managerId: 'e-grace', status: 'ACTIVE', enabledMethods: ['MOBILE_MONEY', 'CARD_SOFTPOS', 'QR', 'PAYMENT_LINK'], tillLabel: 'Till •••• 4417', createdAt: iso(start) },
    { id: 'b-cbd', name: 'CBD · Moi Avenue', address: 'Moi Avenue, Nairobi CBD', city: 'Nairobi', country: 'KE', phone: '+254 722 100 200', managerId: 'e-amina', status: 'ACTIVE', enabledMethods: ['MOBILE_MONEY', 'CARD_SOFTPOS', 'QR', 'PAYMENT_LINK'], tillLabel: 'Till •••• 9025', createdAt: iso(start + 20 * 24 * H) },
    { id: 'b-kilimani', name: 'Kilimani', address: 'Argwings Kodhek Road, Kilimani', city: 'Nairobi', country: 'KE', phone: null, managerId: null, status: 'ACTIVE', enabledMethods: ['MOBILE_MONEY', 'QR', 'CARD_SOFTPOS'], tillLabel: 'Till •••• 7731', createdAt: iso(start + 60 * 24 * H) },
  ];
  db.branches = branches;

  const recent = (h: number) => now - h * H;
  db.employees = [
    employee('e-owner', 'Wanjiru', 'Kamau', DEMO_OWNER_PHONE, 'OWNER', [], 'ACTIVE', start, recent(0.2)),
    employee('e-daniel', 'Daniel', 'Otieno', '+254722000111', 'ADMIN', [], 'ACTIVE', start + 5 * 24 * H, recent(3)),
    employee('e-grace', 'Grace', 'Mwangi', '+254722000222', 'BRANCH_MANAGER', ['b-westlands'], 'ACTIVE', start + 6 * 24 * H, recent(1)),
    employee('e-amina', 'Amina', 'Hassan', '+254722000333', 'BRANCH_MANAGER', ['b-cbd'], 'ACTIVE', start + 21 * 24 * H, recent(2)),
    employee('e-brian', 'Brian', 'Kiprop', '+254733000444', 'CASHIER', ['b-westlands'], 'ACTIVE', start + 7 * 24 * H, recent(0.5), ['dev-west-1']),
    employee('e-faith', 'Faith', 'Achieng', '+254733000555', 'CASHIER', ['b-westlands'], 'ACTIVE', start + 30 * 24 * H, recent(5)),
    employee('e-kevin', 'Kevin', 'Mutua', '+254733000666', 'CASHIER', ['b-cbd'], 'ACTIVE', start + 22 * 24 * H, recent(0.7), ['dev-cbd-1']),
    employee('e-peter', 'Peter', 'Njoroge', '+254733000777', 'CASHIER', ['b-kilimani'], 'ACTIVE', start + 61 * 24 * H, recent(1.5), ['dev-kil-1']),
    employee('e-lucy', 'Lucy', 'Wambui', '+254722000888', 'ACCOUNTANT', [], 'ACTIVE', start + 10 * 24 * H, recent(20)),
    employee('e-samuel', 'Samuel', 'Ouma', '+254733000999', 'CASHIER', ['b-kilimani'], 'INVITED', recent(30), null),
    employee('e-james', 'James', 'Karanja', '+254733000123', 'CASHIER', ['b-cbd'], 'SUSPENDED', start + 25 * 24 * H, recent(24 * 9)),
  ];

  const devices: Device[] = [
    { id: 'dev-west-1', name: 'Westlands counter 1', model: 'Samsung Galaxy A54', platform: 'android', branchId: 'b-westlands', assignedEmployeeId: 'e-brian', softpos: 'ACTIVE', softposReason: null, registeredAt: iso(start + 8 * 24 * H), lastSeenAt: iso(recent(0.5)), current: false },
    { id: 'dev-cbd-1', name: 'CBD till', model: 'Tecno Spark 20', platform: 'android', branchId: 'b-cbd', assignedEmployeeId: 'e-kevin', softpos: 'NOT_ELIGIBLE', softposReason: 'This model is not on the SoftPOS partner’s approved device list.', registeredAt: iso(start + 23 * 24 * H), lastSeenAt: iso(recent(0.7)), current: false },
    { id: 'dev-kil-1', name: 'Kilimani counter', model: 'Google Pixel 7a', platform: 'android', branchId: 'b-kilimani', assignedEmployeeId: 'e-peter', softpos: 'ACTIVE', softposReason: null, registeredAt: iso(start + 62 * 24 * H), lastSeenAt: iso(recent(1.5)), current: false },
    { id: 'dev-owner-ios', name: 'Wanjiru’s iPhone', model: 'iPhone 14', platform: 'ios', branchId: null, assignedEmployeeId: 'e-owner', softpos: 'NOT_ELIGIBLE', softposReason: 'Tap to Pay on iPhone is not offered by the current acquiring partner.', registeredAt: iso(start), lastSeenAt: iso(recent(26)), current: false },
  ];
  db.devices = devices;

  db.settlementAccounts = [
    { id: 'sa-equity', kind: 'BANK', institution: 'Equity Bank', accountName: 'Savanna Fresh Mart Ltd', accountMasked: '•••• 4821', primary: true, status: 'VERIFIED', schedule: 'DAILY', createdAt: iso(start + 3 * 24 * H) },
    { id: 'sa-kcb', kind: 'BANK', institution: 'KCB Bank', accountName: 'Savanna Fresh Mart Ltd', accountMasked: '•••• 0917', primary: false, status: 'VERIFIED', schedule: 'DAILY', createdAt: iso(start + 40 * 24 * H) },
  ];

  // ---------- Payments: 35 days of trading ----------
  const cashiers: Record<string, string[]> = { 'b-westlands': ['e-brian', 'e-faith', 'e-grace'], 'b-cbd': ['e-kevin', 'e-amina'], 'b-kilimani': ['e-peter'] };
  const volume: Record<string, [number, number]> = { 'b-westlands': [16, 26], 'b-cbd': [20, 32], 'b-kilimani': [9, 16] };
  const deviceOf: Record<string, string> = { 'b-westlands': 'dev-west-1', 'b-cbd': 'dev-cbd-1', 'b-kilimani': 'dev-kil-1' };

  const methodPick = (branchId: string): PaymentMethod => {
    const r = rnd();
    if (r < 0.66) return 'MOBILE_MONEY';
    if (r < 0.8) return 'QR';
    if (r < 0.94) return branchId === 'b-cbd' ? 'MOBILE_MONEY' : 'CARD_SOFTPOS';
    return 'PAYMENT_LINK';
  };
  const amountPick = () => {
    // Log-normal around ~KES 900, rounded to the nearest 10.
    const u = Math.max(1e-9, rnd());
    const v = rnd();
    const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    const raw = Math.exp(6.8 + 0.95 * z);
    return String(Math.min(48000, Math.max(50, Math.round(raw / 10) * 10)));
  };

  let seq = 0;
  for (let back = 34; back >= 0; back--) {
    const key = addDays(todayKey, -back);
    const open = dayStart(key) + 7 * H;
    const weekday = new Date(dayStart(key) + OFFSET * M).getUTCDay();
    const boost = weekday === 5 || weekday === 6 ? 1.35 : weekday === 0 ? 0.8 : 1;
    for (const b of branches) {
      if (dayStart(key) < Date.parse(b.createdAt)) continue;
      const [lo, hi] = volume[b.id] ?? [10, 20];
      const n = Math.round((lo + rnd() * (hi - lo)) * boost);
      for (let i = 0; i < n; i++) {
        const created = open + Math.floor(rnd() * 14 * H);
        if (created > now - 2 * M) continue;
        seq++;
        const method = methodPick(b.id);
        const providerId = method === 'CARD_SOFTPOS' ? null : rnd() < 0.9 ? 'mpesa-ke' : 'airtel-ke';
        const amount = amountPick();
        const r = rnd();
        const isRecent = now - created < 36 * H;
        let status: PaymentStatus = 'SUCCESSFUL';
        if (r < 0.055) status = 'FAILED';
        else if (r < 0.07) status = method === 'QR' ? 'EXPIRED' : 'CANCELLED';
        else if (r < 0.08 && isRecent) status = 'PENDING';
        else if (r < 0.09) status = rnd() < 0.6 ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        else if (r < 0.094) status = 'REVERSED';
        const confirmed = ['SUCCESSFUL', 'REFUNDED', 'PARTIALLY_REFUNDED', 'REVERSED'].includes(status);
        const fee = confirmed ? feeFor(method, amount) : null;
        const cashierId = pick(cashiers[b.id] ?? ['e-owner']);
        const name = `${pick(FIRST_NAMES)} ${pick(LAST_INITIALS)}.`;
        const id = `p-${seq.toString(36).padStart(5, '0')}`;
        const refundedAmount = status === 'REFUNDED' ? amount : status === 'PARTIALLY_REFUNDED' ? new Decimal(amount).div(2).toDecimalPlaces(0).toFixed() : '0';
        const isCard = method === 'CARD_SOFTPOS';
        const verifiedAt = created + 20_000 + Math.floor(rnd() * 25_000);
        const p: MockPayment = {
          id,
          reference: `WLP-${key.replace(/-/g, '').slice(2)}-${seq.toString().padStart(4, '0')}`,
          method,
          provider: providerId ? { id: providerId, name: PROVIDERS[providerId as keyof typeof PROVIDERS].name } : { id: 'acq-demo', name: 'Visa / Mastercard' },
          amount,
          currency: 'KES',
          fee,
          net: fee ? netFor(amount, fee) : null,
          status,
          settlementStatus: confirmed ? 'UNSETTLED' : 'NOT_APPLICABLE',
          settlementId: null,
          branchId: b.id,
          cashierId,
          deviceId: deviceOf[b.id] ?? null,
          description: method === 'PAYMENT_LINK' ? pick(['Home delivery order', 'Catering order', 'Office supplies order', 'Weekly fruit box']) : null,
          customer: isCard
            ? { name: null, phoneMasked: null, cardScheme: rnd() < 0.62 ? 'VISA' : 'MASTERCARD', cardLast4: String(1000 + Math.floor(rnd() * 8999)) }
            : { name: confirmed ? name : null, phoneMasked: `+254 7•• ••• ${String(100 + Math.floor(rnd() * 899))}`, cardScheme: null, cardLast4: null },
          providerReference: confirmed && !isCard ? `S${(created / 1000).toString(36).toUpperCase().slice(-6)}${seq.toString(36).toUpperCase()}` : null,
          acquirerReference: confirmed && isCard ? `AUTH${String(100000 + seq).slice(-6)}` : null,
          verification: confirmed ? { verified: true, verifiedAt: iso(verifiedAt), source: isCard ? 'ACQUIRER_RESPONSE' : rnd() < 0.85 ? 'PROVIDER_CALLBACK' : 'STATUS_QUERY' } : { verified: false, verifiedAt: null, source: null },
          failureCode: status === 'FAILED' ? (isCard ? 'CARD_DECLINED' : pick(['INSUFFICIENT_FUNDS', 'CUSTOMER_CANCELLED', 'WRONG_PIN'])) : null,
          failureReason: status === 'FAILED' ? (isCard ? 'The card issuer declined the payment.' : 'The customer did not complete the payment on their phone.') : null,
          qr: null,
          softposSession: null,
          linkId: null,
          refundedAmount,
          refunds:
            refundedAmount !== '0'
              ? [{ id: `r-${id}`, paymentId: id, amount: refundedAmount, currency: 'KES', reason: pick(['Item returned', 'Charged twice by mistake', 'Order cancelled']), status: 'COMPLETED', requestedBy: 'e-grace', providerReference: `RF${seq}`, createdAt: iso(created + 3 * H), completedAt: iso(created + 3 * H + 40_000) }]
              : [],
          timeline: [],
          expiresAt: null,
          createdAt: iso(created),
          updatedAt: iso(created + 60_000),
          sandbox: true,
          script: [],
          live: false,
          refundDue: {},
        };
        p.timeline.push({ status: 'INITIATED', at: iso(created), source: 'CASHIER', note: isCard ? 'Tap to Pay started' : method === 'QR' ? 'QR shown to customer' : 'Payment request created' });
        if (!isCard) p.timeline.push({ status: 'AWAITING_CONFIRMATION', at: iso(created + 4000), source: 'PROVIDER', note: 'Customer prompted to approve' });
        if (confirmed) p.timeline.push({ status: 'SUCCESSFUL', at: iso(verifiedAt), source: 'WELIPA', note: 'Confirmation verified' });
        if (status === 'FAILED' || status === 'CANCELLED' || status === 'EXPIRED') p.timeline.push({ status, at: iso(created + 60_000), source: 'PROVIDER', note: p.failureReason });
        if (status === 'PENDING') p.timeline.push({ status: 'PENDING', at: iso(created + 90_000), source: 'WELIPA', note: 'No confirmation from the provider yet. Checking.' });
        if (status === 'REFUNDED' || status === 'PARTIALLY_REFUNDED') p.timeline.push({ status, at: iso(created + 3 * H + 40_000), source: 'PROVIDER', note: 'Refund completed' });
        if (status === 'REVERSED') p.timeline.push({ status: 'REVERSED', at: iso(created + 2 * H), source: 'PROVIDER', note: 'Reversed by the provider after a customer claim' });
        db.payments.push(p);
      }
    }
  }
  db.payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // ---------- Settlements: each business day is paid out the next morning ----------
  const byDay = new Map<string, MockPayment[]>();
  for (const p of db.payments) {
    const k = dayOf(p);
    byDay.set(k, [...(byDay.get(k) ?? []), p]);
  }
  const settlements: Settlement[] = [];
  for (let back = 34; back >= 1; back--) {
    const key = addDays(todayKey, -back);
    const items = byDay.get(key) ?? [];
    const totals = settlementTotals(items);
    const expected = dayStart(addDays(key, 1)) + 10 * H;
    let status: Settlement['status'] = 'SETTLED';
    let note: string | null = null;
    if (back === 1) status = now >= expected ? 'PROCESSING' : 'PENDING';
    if (back === 9) {
      status = 'ON_HOLD';
      note = 'Held while the acquirer reviews a disputed card payment. Expected release within 3 business days.';
    }
    if (back === 16) {
      status = 'FAILED';
      note = 'The bank rejected the credit (account name mismatch). It will be retried to the KCB Bank account.';
    }
    const id = `s-${key}`;
    const dest = back === 16 ? { institution: 'Equity Bank', accountMasked: '•••• 4821' } : { institution: 'Equity Bank', accountMasked: '•••• 4821' };
    const ss: Settlement = {
      id,
      reference: `STL-${key.replace(/-/g, '')}`,
      periodStart: iso(dayStart(key)),
      periodEnd: iso(dayStart(addDays(key, 1)) - 1000),
      currency: 'KES',
      ...totals,
      status,
      expectedAt: iso(expected),
      settledAt: status === 'SETTLED' ? iso(expected + (18 + Math.floor(rnd() * 40)) * M) : null,
      destination: dest,
      providerReference: status === 'SETTLED' ? `EQ${key.replace(/-/g, '')}${Math.floor(rnd() * 900 + 100)}` : null,
      paymentCount: items.filter((p) => ['SUCCESSFUL', 'REFUNDED', 'PARTIALLY_REFUNDED', 'REVERSED'].includes(p.status)).length,
      note,
      byMethod: (['MOBILE_MONEY', 'QR', 'CARD_SOFTPOS', 'PAYMENT_LINK'] as const)
        .map((m) => {
          const ms = items.filter((p) => p.method === m && ['SUCCESSFUL', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(p.status));
          return { key: m, label: m, gross: ms.reduce((a, p) => a.plus(p.amount), new Decimal(0)).toFixed(2), count: ms.length };
        })
        .filter((x) => x.count > 0),
    };
    settlements.push(ss);
    const pStatus = status === 'SETTLED' ? 'SETTLED' : status === 'ON_HOLD' ? 'ON_HOLD' : status === 'FAILED' ? 'FAILED' : status === 'PROCESSING' ? 'PROCESSING' : 'PENDING';
    for (const p of items) {
      if (p.settlementStatus === 'UNSETTLED') {
        p.settlementStatus = pStatus;
        p.settlementId = id;
      }
    }
  }
  db.settlements = settlements.reverse();

  // ---------- Payment links ----------
  const linkBase = 'https://pay.welipa.example/l/';
  const mkLink = (id: string, amount: string, description: string, status: 'ACTIVE' | 'PAID' | 'EXPIRED' | 'CANCELLED', createdH: number, customerName: string | null) => {
    const created = now - createdH * H;
    const paid = status === 'PAID' ? db.payments.find((p) => p.method === 'PAYMENT_LINK' && p.status === 'SUCCESSFUL' && !p.linkId) : undefined;
    if (paid) {
      paid.linkId = id;
      paid.description = description;
    }
    db.links.push({
      id,
      url: `${linkBase}${id.slice(2)}`,
      amount: paid ? paid.amount : amount,
      currency: 'KES',
      description,
      branchId: paid?.branchId ?? 'b-westlands',
      customerName,
      customerPhoneMasked: customerName ? '+254 7•• ••• 214' : null,
      status,
      expiresAt: iso(status === 'EXPIRED' ? created + 24 * H : created + 72 * H),
      createdAt: iso(paid ? Date.parse(paid.createdAt) - 2 * H : created),
      createdBy: 'e-grace',
      paidAt: paid ? (paid.verification.verifiedAt ?? paid.createdAt) : null,
      paymentIds: paid ? [paid.id] : [],
      allowedMethods: ['MOBILE_MONEY', 'CARD_SOFTPOS'],
      sandbox: true,
    });
  };
  mkLink('l-7hq2ma', '6500', 'Catering order – Friday office lunch', 'ACTIVE', 3, 'Kamau & Co. Advocates');
  mkLink('l-3kd9wp', '2350', 'Weekly fruit box', 'ACTIVE', 20, 'Mercy W.');
  mkLink('l-9mx1zt', '0', 'Home delivery order', 'PAID', 30, 'John O.');
  mkLink('l-4pa8rv', '0', 'Office supplies order', 'PAID', 70, null);
  mkLink('l-2ce5nb', '18400', 'Event drinks package', 'EXPIRED', 100, 'Brightstar Events');
  mkLink('l-8ty6ql', '1200', 'Birthday cake deposit', 'CANCELLED', 140, 'Ann K.');

  // ---------- Reconciliation exceptions ----------
  const succ = db.payments.filter((p) => p.status === 'SUCCESSFUL' && p.method === 'MOBILE_MONEY');
  const pending = db.payments.find((p) => p.status === 'PENDING');
  const reversed = db.payments.find((p) => p.status === 'REVERSED');
  const refunded = db.payments.find((p) => p.status === 'PARTIALLY_REFUNDED');
  const heldSettlement = db.settlements.find((s) => s.status === 'ON_HOLD');
  const settled = db.settlements.find((s) => s.status === 'SETTLED');
  const side = (p: MockPayment, source: 'WELIPA' | 'PROVIDER', amount = p.amount) => ({ source, reference: source === 'WELIPA' ? p.reference : (p.providerReference ?? 'n/a'), amount, status: p.status, at: p.createdAt });
  const det = (h: number) => [{ at: iso(now - h * H), actor: 'Reconciliation engine', action: 'DETECTED' as const, note: null }];
  const ex: ReconException[] = [];
  const s0 = succ[3];
  const s1 = succ[12];
  const s2 = succ[25];
  if (s0) ex.push({ id: 'x-amount', type: 'AMOUNT_MISMATCH', status: 'OPEN', currency: 'KES', detectedAt: iso(now - 5 * H), paymentId: s0.id, settlementId: null, branchId: s0.branchId, welipaRecord: side(s0, 'WELIPA'), externalRecord: { ...side(s0, 'PROVIDER', new Decimal(s0.amount).minus(450).abs().toFixed()), status: 'COMPLETED' }, difference: new Decimal(s0.amount).minus(450).abs().minus(s0.amount).toFixed(), summary: 'M-Pesa statement shows a lower amount than the Welipa record.', audit: det(5), resolution: null });
  if (s1) ex.push({ id: 'x-dup', type: 'DUPLICATE', status: 'OPEN', currency: 'KES', detectedAt: iso(now - 9 * H), paymentId: s1.id, settlementId: null, branchId: s1.branchId, welipaRecord: side(s1, 'WELIPA'), externalRecord: { ...side(s1, 'PROVIDER'), status: 'COMPLETED ×2' }, difference: null, summary: 'The provider statement lists the same receipt twice. Welipa recorded one payment.', audit: det(9), resolution: null });
  if (pending) ex.push({ id: 'x-missing', type: 'MISSING_CONFIRMATION', status: 'INVESTIGATING', currency: 'KES', detectedAt: iso(now - 4 * H), paymentId: pending.id, settlementId: null, branchId: pending.branchId, welipaRecord: side(pending, 'WELIPA'), externalRecord: null, difference: null, summary: 'Payment request sent but no confirmation has been received or found in the provider statement.', audit: [...det(4), { at: iso(now - 3 * H), actor: 'Lucy Wambui', action: 'STATUS_CHANGED', note: 'Asked M-Pesa support for the transaction status.' }], resolution: null });
  ex.push({ id: 'x-unmatched', type: 'UNMATCHED_PROVIDER', status: 'OPEN', currency: 'KES', detectedAt: iso(now - 26 * H), paymentId: null, settlementId: null, branchId: 'b-cbd', welipaRecord: null, externalRecord: { source: 'PROVIDER', reference: 'SKL8Q2ZR1T', amount: '3200', status: 'COMPLETED', at: iso(now - 30 * H) }, difference: null, summary: 'A customer paid the CBD till directly. There is no matching Welipa payment request.', audit: det(26), resolution: null });
  if (heldSettlement) ex.push({ id: 'x-settle', type: 'SETTLEMENT_DISCREPANCY', status: 'OPEN', currency: 'KES', detectedAt: iso(Date.parse(heldSettlement.expectedAt) + 2 * H), paymentId: null, settlementId: heldSettlement.id, branchId: null, welipaRecord: { source: 'WELIPA', reference: heldSettlement.reference, amount: heldSettlement.net, status: 'EXPECTED', at: heldSettlement.expectedAt }, externalRecord: { source: 'SETTLEMENT', reference: 'Not received', amount: '0', status: 'ON_HOLD', at: heldSettlement.expectedAt }, difference: new Decimal(0).minus(heldSettlement.net).toFixed(2), summary: 'Expected settlement has not reached the bank account. The acquirer placed it on hold.', audit: det(24 * 8), resolution: null });
  if (reversed) ex.push({ id: 'x-reversal', type: 'REVERSAL', status: 'OPEN', currency: 'KES', detectedAt: iso(Date.parse(reversed.createdAt) + 3 * H), paymentId: reversed.id, settlementId: reversed.settlementId, branchId: reversed.branchId, welipaRecord: { ...side(reversed, 'WELIPA'), status: 'SUCCESSFUL' }, externalRecord: { ...side(reversed, 'PROVIDER'), status: 'REVERSED' }, difference: new Decimal(0).minus(reversed.amount).toFixed(), summary: 'The provider reversed a payment that was confirmed earlier. Goods may have been handed over.', audit: det(48), resolution: null });
  if (refunded) ex.push({ id: 'x-refund', type: 'REFUND_DISCREPANCY', status: 'OPEN', currency: 'KES', detectedAt: iso(now - 50 * H), paymentId: refunded.id, settlementId: null, branchId: refunded.branchId, welipaRecord: { ...side(refunded, 'WELIPA', refunded.refundedAmount), status: 'REFUND COMPLETED' }, externalRecord: { ...side(refunded, 'PROVIDER', '0'), status: 'NO REFUND FOUND' }, difference: new Decimal(0).minus(refunded.refundedAmount).toFixed(), summary: 'Welipa recorded a refund the provider statement does not show yet.', audit: det(50), resolution: null });
  if (s2 && settled) ex.push({ id: 'x-timing', type: 'UNMATCHED_WELIPA', status: 'RESOLVED', currency: 'KES', detectedAt: iso(now - 80 * H), paymentId: s2.id, settlementId: settled.id, branchId: s2.branchId, welipaRecord: side(s2, 'WELIPA'), externalRecord: null, difference: null, summary: 'Payment was missing from the provider statement for the day.', audit: [...det(80), { at: iso(now - 60 * H), actor: 'Lucy Wambui', action: 'NOTE', note: 'Found on the next day’s statement (posted after midnight).' }, { at: iso(now - 59 * H), actor: 'Lucy Wambui', action: 'RESOLVED', note: 'Timing difference. Matched to the following day.' }], resolution: { code: 'TIMING_DIFFERENCE', note: 'Matched to the following day’s statement.', by: 'Lucy Wambui', at: iso(now - 59 * H) } });
  db.exceptions = ex;

  // ---------- Activity and notifications ----------
  const act = (employeeId: string, action: MockDb['activity'][number]['action'], h: number, detail: string | null, branchId: string | null, deviceName: string | null) =>
    db.activity.push({ id: `a-${db.activity.length + 1}`, employeeId, action, detail, branchId, deviceName, at: iso(now - h * H) });
  act('e-brian', 'SIGNED_IN', 0.6, null, 'b-westlands', 'Westlands counter 1');
  act('e-kevin', 'SIGNED_IN', 0.8, null, 'b-cbd', 'CBD till');
  act('e-grace', 'REFUND_REQUESTED', 3, 'Refund on a Westlands payment', 'b-westlands', 'Grace’s phone');
  act('e-grace', 'LINK_CREATED', 3.2, 'Catering order – Friday office lunch', 'b-westlands', 'Grace’s phone');
  act('e-lucy', 'RECON_NOTE', 3, 'Asked M-Pesa support for a transaction status', null, 'Office laptop');
  act('e-owner', 'TEAM_UPDATED', 30, 'Invited Samuel Ouma as Cashier (Kilimani)', null, 'Wanjiru’s iPhone');
  act('e-daniel', 'BRANCH_UPDATED', 50, 'Enabled Tap to Pay at Kilimani', 'b-kilimani', 'Office laptop');
  act('e-owner', 'TEAM_UPDATED', 24 * 9, 'Suspended James Karanja', null, 'Wanjiru’s iPhone');
  act('e-peter', 'SIGNED_IN', 1.6, null, 'b-kilimani', 'Kilimani counter');
  act('e-owner', 'SETTLEMENT_ACCOUNT_CHANGED', 24 * 80, 'Added KCB Bank •••• 0917', null, 'Wanjiru’s iPhone');
  db.activity.sort((a, b) => b.at.localeCompare(a.at));

  const lastSettled = db.settlements.find((s) => s.status === 'SETTLED');
  const n = (id: string, kind: MockDb['notifications'][number]['kind'], title: string, body: string, h: number, read: boolean, target: MockDb['notifications'][number]['target']) =>
    db.notifications.push({ id, kind, title, body, at: iso(now - h * H), read, target });
  n('n-1', 'RECONCILIATION', 'Amount mismatch found', 'An M-Pesa payment does not match the provider statement. Review it in Reconciliation.', 5, false, { type: 'exception', id: 'x-amount' });
  if (lastSettled) n('n-2', 'SETTLEMENT', 'Settlement sent to Equity Bank', `${lastSettled.reference} has been paid to •••• 4821.`, 20, false, { type: 'settlement', id: lastSettled.id });
  if (heldSettlement) n('n-3', 'SETTLEMENT', 'Settlement on hold', `${heldSettlement.reference} is on hold while the acquirer reviews a disputed payment.`, 24 * 8, true, { type: 'settlement', id: heldSettlement.id });
  n('n-4', 'TEAM', 'Invitation sent', 'Samuel Ouma has been invited as a Cashier at Kilimani.', 30, true, { type: 'employee', id: 'e-samuel' });
  n('n-5', 'SECURITY', 'New sign-in', 'Brian Kiprop signed in on Westlands counter 1.', 0.6, true, null);
  db.notifications.sort((a, b) => b.at.localeCompare(a.at));
  return db;
}
