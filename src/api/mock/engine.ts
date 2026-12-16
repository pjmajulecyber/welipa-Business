import { Decimal } from 'decimal.js';

import { addDays, businessDayKey, businessDayStart } from '@/lib/dates';

import type { AppNotification, Payment, PaymentStatus } from '../schemas';
import type { MockDb, MockPayment, Step } from './db';
import { feeFor, netFor } from './fixtures';

export const OFFSET = 180; // Africa/Nairobi, UTC+3, no DST.

export const PENDING_STATUSES: PaymentStatus[] = ['INITIATED', 'PROCESSING', 'AWAITING_CONFIRMATION', 'PENDING'];
export const FAILED_STATUSES: PaymentStatus[] = ['FAILED', 'CANCELLED', 'EXPIRED'];
/** The provider/acquirer confirmed money moved at some point. */
export const CONFIRMED_STATUSES: PaymentStatus[] = ['SUCCESSFUL', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REVERSED'];
/** Counted as sales. Reversed payments are excluded. */
export const SALE_STATUSES: PaymentStatus[] = ['SUCCESSFUL', 'PARTIALLY_REFUNDED', 'REFUNDED'];

const iso = (ms: number) => new Date(ms).toISOString();

export function nextId(db: MockDb, prefix: string): string {
  db.counter += 1;
  return `${prefix}${db.counter.toString(36).toUpperCase().padStart(5, '0')}`;
}

function notify(db: MockDb, n: Omit<AppNotification, 'id' | 'read'>) {
  db.notifications.unshift({ ...n, id: nextId(db, 'n-'), read: false });
}

/**
 * Applies every scheduled step whose time has passed. SUCCESSFUL is only ever reached through a
 * step that carries `verify`, i.e. after the backend has checked the provider's confirmation.
 */
export function advance(db: MockDb, p: MockPayment, now: number): boolean {
  let changed = false;
  while (p.script.length > 0 && (p.script[0]?.atMs ?? Infinity) <= now) {
    const step = p.script.shift() as Step;
    applyStep(db, p, step);
    changed = true;
  }
  if (p.expiresAt && Date.parse(p.expiresAt) <= now && (p.status === 'AWAITING_CONFIRMATION' || p.status === 'INITIATED') && p.script.length === 0) {
    p.status = 'EXPIRED';
    p.settlementStatus = 'NOT_APPLICABLE';
    p.timeline.push({ status: 'EXPIRED', at: p.expiresAt, source: 'WELIPA', note: 'Payment request expired before the customer paid' });
    p.updatedAt = p.expiresAt;
    changed = true;
  }
  for (const r of p.refunds) {
    const due = p.refundDue[r.id];
    if (r.status === 'PROCESSING' && due !== undefined && due <= now) {
      r.status = 'COMPLETED';
      r.completedAt = iso(due);
      r.providerReference = `RF${r.id.replace(/\W/g, '').slice(-6)}`;
      delete p.refundDue[r.id];
      p.refundedAmount = new Decimal(p.refundedAmount).plus(r.amount).toFixed();
      p.status = new Decimal(p.refundedAmount).gte(p.amount) ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      p.timeline.push({ status: p.status, at: r.completedAt, source: 'PROVIDER', note: `Refund ${r.providerReference} completed` });
      p.updatedAt = r.completedAt;
      if (p.live) notify(db, { kind: 'REFUND', title: 'Refund completed', body: `Refund for ${p.reference} has been sent to the customer.`, at: r.completedAt, target: { type: 'payment', id: p.id } });
      changed = true;
    }
  }
  return changed;
}

function applyStep(db: MockDb, p: MockPayment, s: Step) {
  const at = iso(s.atMs);
  if (s.customer) p.customer = { ...p.customer, ...s.customer };
  if (s.fail) {
    p.failureCode = s.fail.code;
    p.failureReason = s.fail.reason;
  }
  if (s.verify) {
    // Backend verified the confirmation (signed callback + status query, or acquirer response).
    p.verification = { verified: true, verifiedAt: at, source: s.verify };
    p.fee = feeFor(p.method, p.amount);
    p.net = netFor(p.amount, p.fee);
    p.settlementStatus = 'UNSETTLED';
    if (!p.providerReference && p.method !== 'CARD_SOFTPOS') p.providerReference = `S${p.id.replace(/\W/g, '').slice(-9).toUpperCase()}`;
    if (p.method === 'CARD_SOFTPOS' && !p.acquirerReference) p.acquirerReference = `AUTH${p.id.replace(/\W/g, '').slice(-6)}`;
  }
  if (s.status) {
    // Guard: SUCCESSFUL without verification is refused, whatever a script says.
    if (s.status === 'SUCCESSFUL' && !p.verification.verified) throw new Error('Refusing SUCCESSFUL without verification');
    p.status = s.status;
    if (FAILED_STATUSES.includes(s.status)) p.settlementStatus = 'NOT_APPLICABLE';
  }
  p.timeline.push({ status: p.status, at, source: s.source, note: s.note });
  p.updatedAt = at;

  if (s.status === 'SUCCESSFUL') {
    if (p.linkId) {
      const link = db.links.find((l) => l.id === p.linkId);
      if (link && link.status === 'ACTIVE') {
        link.status = 'PAID';
        link.paidAt = at;
      }
    }
    if (p.live) notify(db, { kind: 'PAYMENT_SUCCESS', title: 'Payment received', body: `${p.currency} ${p.amount} · ${p.reference} · verified`, at, target: { type: 'payment', id: p.id } });
  }
  if (p.live && s.status === 'FAILED') notify(db, { kind: 'PAYMENT_FAILED', title: 'Payment not completed', body: `${p.reference}: ${p.failureReason ?? 'The payment did not go through.'}`, at, target: { type: 'payment', id: p.id } });
  if (p.live && s.status === 'PENDING') notify(db, { kind: 'PAYMENT_PENDING', title: 'Payment pending', body: `${p.reference}: no confirmation yet. We keep checking.`, at, target: { type: 'payment', id: p.id } });
}

export function advanceAll(db: MockDb, now: number) {
  db.payments.forEach((p) => advance(db, p, now));
}

/** Public view of a mock payment. */
export function publicPayment(p: MockPayment): Payment {
  const { script, live, refundDue, ...rest } = p;
  return rest;
}

const D = (v: string | null | undefined) => new Decimal(v ?? '0');

/** Settlement maths shared by the seed, the dashboard and tests. */
export function settlementTotals(payments: Pick<Payment, 'status' | 'amount' | 'fee' | 'refundedAmount'>[]) {
  let gross = new Decimal(0);
  let fees = new Decimal(0);
  let refunds = new Decimal(0);
  let reversals = new Decimal(0);
  for (const p of payments) {
    if (!CONFIRMED_STATUSES.includes(p.status)) continue;
    gross = gross.plus(p.amount);
    if (p.status === 'REVERSED') reversals = reversals.plus(p.amount);
    else {
      fees = fees.plus(D(p.fee));
      refunds = refunds.plus(D(p.refundedAmount));
    }
  }
  const net = gross.minus(fees).minus(refunds).minus(reversals);
  return { gross: gross.toFixed(2), fees: fees.toFixed(2), refunds: refunds.toFixed(2), reversals: reversals.toFixed(2), net: net.toFixed(2) };
}

export function sumAmounts(values: (string | null)[]): string {
  return values.reduce((acc, v) => acc.plus(D(v)), new Decimal(0)).toFixed(2);
}

/** Inclusive list of day keys between two keys. */
export function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let k = from; k <= to && out.length < 400; k = addDays(k, 1)) out.push(k);
  return out;
}

export function dayOf(p: { createdAt: string }) {
  return businessDayKey(p.createdAt, OFFSET);
}

export function today(now: number) {
  return businessDayKey(now, OFFSET);
}

export function dayStart(key: string) {
  return businessDayStart(key, OFFSET);
}

export function isSale(p: Payment) {
  return SALE_STATUSES.includes(p.status);
}

export function groupTotals<T extends Payment>(items: T[], keyOf: (p: T) => string, labelOf: (key: string) => string) {
  const map = new Map<string, { gross: Decimal; count: number }>();
  for (const p of items) {
    if (!isSale(p)) continue;
    const k = keyOf(p);
    const cur = map.get(k) ?? { gross: new Decimal(0), count: 0 };
    cur.gross = cur.gross.plus(p.amount);
    cur.count += 1;
    map.set(k, cur);
  }
  return Array.from(map.entries())
    .map(([key, v]) => ({ key, label: labelOf(key), gross: v.gross.toFixed(2), count: v.count }))
    .sort((a, b) => new Decimal(b.gross).comparedTo(a.gross));
}
