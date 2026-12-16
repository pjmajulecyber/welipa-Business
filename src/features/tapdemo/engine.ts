/**
 * Tap to Pay DEMO engine.
 *
 * Simulates the cashier's experience only. It never reads a card, never calls the payment API
 * (mock or real) and never produces a Payment: demo results live in their own store, are always
 * labelled DEMO, and are never counted in sales, settlements, reports or reconciliation.
 */
import { compare, toAmountString, toDecimal } from '@/lib/money';

export const DEMO_CURRENCY = 'KES';
export const DEMO_MIN = '10';
export const DEMO_MAX = '150000';
export const DEMO_TERMINAL = 'DEMO-001';
/** How long the "processing" state lasts. Short, so the demo stays snappy. */
export const DEMO_PROCESSING_MS = 1400;

export type DemoStatus = 'APPROVED' | 'DECLINED';

export type DemoTransaction = {
  id: string;
  reference: string;
  amount: string;
  currency: typeof DEMO_CURRENCY;
  status: DemoStatus;
  createdAt: string;
  branchName: string | null;
  cashierName: string | null;
  merchantName: string | null;
  location: string | null;
  phone: string | null;
  terminalId: string;
  /** Always true: lets every consumer assert it is handling demo data. */
  demo: true;
};

export type AmountCheck = { ok: true; amount: string } | { ok: false; reason: 'empty' | 'min' | 'max' };

export function checkDemoAmount(input: string): AmountCheck {
  if (!input || toDecimal(input).lte(0)) return { ok: false, reason: 'empty' };
  if (compare(input, DEMO_MIN) < 0) return { ok: false, reason: 'min' };
  if (compare(input, DEMO_MAX) > 0) return { ok: false, reason: 'max' };
  return { ok: true, amount: toAmountString(input, DEMO_CURRENCY) };
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** "DEMO-261216-7KQ2": always starts with DEMO so it can never pass for a real reference. */
export function demoReference(now: Date, rand: () => number = Math.random): string {
  const p = new Intl.DateTimeFormat('en-GB', { year: '2-digit', month: '2-digit', day: '2-digit', timeZone: 'Africa/Nairobi' }).formatToParts(now);
  const part = (t: string) => p.find((x) => x.type === t)?.value ?? '00';
  let suffix = '';
  for (let i = 0; i < 4; i++) suffix += ALPHABET[Math.floor(rand() * ALPHABET.length)];
  return `DEMO-${part('year')}${part('month')}${part('day')}-${suffix}`;
}

export type DemoContext = Pick<DemoTransaction, 'branchName' | 'cashierName' | 'merchantName' | 'location' | 'phone'>;

export function makeDemoTransaction(amount: string, status: DemoStatus, ctx: DemoContext, now = new Date(), rand: () => number = Math.random): DemoTransaction {
  const reference = demoReference(now, rand);
  return {
    id: `demo_${now.getTime().toString(36)}_${reference.slice(-4).toLowerCase()}`,
    reference,
    amount: toAmountString(amount, DEMO_CURRENCY),
    currency: DEMO_CURRENCY,
    status,
    createdAt: now.toISOString(),
    terminalId: DEMO_TERMINAL,
    demo: true,
    ...ctx,
  };
}
