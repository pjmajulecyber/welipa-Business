import type { TFunction } from 'i18next';

import type { Branch, Merchant, Payment } from '@/api/schemas';
import { toDecimal } from '@/lib/money';

import { channelLabel } from '../payments/names';
import { canIssueReceipt } from '../payments/receipt';
import type { DemoTransaction } from '../tapdemo/engine';

/**
 * A point-of-sale payment receipt (customer copy). Never an invoice: it records money that was
 * received, so it only exists for a verified, successful payment, or for a clearly marked
 * DEMO result that moved no money.
 */
export type ReceiptData = {
  demo: boolean;
  merchantName: string;
  branchName: string | null;
  location: string | null;
  phone: string | null;
  reference: string;
  terminalId: string | null;
  merchantId: string | null;
  /** ISO time the payment was confirmed. */
  at: string;
  cashier: string | null;
  /** Upper-case method line, e.g. "M-PESA" or "CARD CONTACTLESS". */
  method: string;
  /** Masked card from the acquirer's response only (scheme + last 4). Never invented. */
  card: string | null;
  providerReference: string | null;
  /** Authorisation code from the acquirer's response only. Never invented. */
  authCode: string | null;
  amount: string;
  currency: string;
};

export type ReceiptRow =
  | { kind: 'banner'; text: string }
  | { kind: 'title'; text: string }
  | { kind: 'center'; text: string; bold?: boolean }
  | { kind: 'heading'; text: string }
  | { kind: 'pair'; label: string; value: string }
  | { kind: 'total'; label: string; value: string }
  | { kind: 'divider' }
  | { kind: 'space' };

/** Receipt amounts always show two decimals: "KES 2,000.00". */
export function receiptMoney(amount: string, currency: string): string {
  const fixed = toDecimal(amount).abs().toFixed(2);
  const [i = '0', f = '00'] = fixed.split('.');
  return `${currency} ${i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${f}`;
}

const TZ = 'Africa/Nairobi';
export function receiptDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ }).format(new Date(iso));
}
export function receiptTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: TZ }).format(new Date(iso));
}

type Ctx = { merchant: Merchant | undefined; branch: Branch | undefined; cashier: string | null; terminalId: string | null };

function place(merchant: Merchant | undefined, branch: Branch | undefined) {
  if (branch) return [branch.address, branch.city].filter(Boolean).join(', ');
  return merchant ? merchant.city : null;
}

/** Receipt for a real payment. Throws unless the payment is SUCCESSFUL and verified. */
export function receiptFromPayment(p: Payment, ctx: Ctx, t: TFunction): ReceiptData {
  if (!canIssueReceipt(p)) throw new Error('Receipt only for verified, successful payments');
  const card = p.method === 'CARD_SOFTPOS' && p.customer.cardLast4 ? `${p.customer.cardScheme ?? 'CARD'} **** ${p.customer.cardLast4}` : null;
  return {
    demo: false,
    merchantName: ctx.merchant?.tradingName ?? '',
    branchName: ctx.branch?.name ?? null,
    location: place(ctx.merchant, ctx.branch),
    phone: ctx.branch?.phone ?? ctx.merchant?.contactPhone ?? null,
    reference: p.reference,
    terminalId: ctx.terminalId,
    merchantId: ctx.merchant?.id ?? null,
    at: p.verification.verifiedAt ?? p.updatedAt,
    cashier: ctx.cashier,
    method: (p.method === 'CARD_SOFTPOS' ? t('receipt.pos.cardContactless') : channelLabel(p, t)).toUpperCase(),
    card,
    providerReference: p.providerReference,
    authCode: p.method === 'CARD_SOFTPOS' ? p.acquirerReference : null,
    amount: p.amount,
    currency: p.currency,
  };
}

/** Receipt for a DEMO result. Only an approved demo gets one; it is always marked DEMO. */
export function receiptFromDemo(d: DemoTransaction, t: TFunction): ReceiptData {
  if (!d.demo || d.status !== 'APPROVED') throw new Error('Demo receipt only for an approved demo');
  return {
    demo: true,
    merchantName: d.merchantName ?? 'Welipa Business',
    branchName: d.branchName,
    location: d.location,
    phone: d.phone,
    reference: d.reference,
    terminalId: d.terminalId,
    merchantId: null,
    at: d.createdAt,
    cashier: d.cashierName,
    method: t('receipt.pos.demoCard').toUpperCase(),
    // A demo never reads a card and never gets an authorisation: no card line, no auth code.
    card: null,
    providerReference: null,
    authCode: null,
    amount: d.amount,
    currency: d.currency,
  };
}

/** The rows of a receipt, in print order. Screen, print HTML and PDF all render these. */
export function receiptRows(r: ReceiptData, t: TFunction): ReceiptRow[] {
  const rows: ReceiptRow[] = [];
  const pair = (label: string, value: string | null | undefined) => {
    if (value) rows.push({ kind: 'pair', label, value });
  };
  if (r.demo) rows.push({ kind: 'banner', text: t('receipt.pos.demoBanner') }, { kind: 'center', text: t('receipt.pos.demoNotReal') }, { kind: 'divider' });
  rows.push({ kind: 'title', text: r.merchantName.toUpperCase() });
  if (r.branchName) rows.push({ kind: 'center', text: r.branchName });
  if (r.location) rows.push({ kind: 'center', text: r.location });
  if (r.phone) rows.push({ kind: 'center', text: t('receipt.pos.tel', { phone: r.phone }) });
  rows.push({ kind: 'divider' }, { kind: 'heading', text: t('receipt.pos.title') }, { kind: 'center', text: t('receipt.pos.customerCopy') }, { kind: 'divider' });
  pair(t('receipt.pos.transaction'), r.reference);
  pair(t('receipt.pos.date'), receiptDate(r.at));
  pair(t('receipt.pos.time'), receiptTime(r.at));
  pair(t('receipt.pos.terminal'), r.terminalId);
  pair(t('receipt.pos.merchantId'), r.merchantId);
  pair(t('receipt.pos.cashier'), r.cashier);
  rows.push({ kind: 'divider' }, { kind: 'heading', text: t('receipt.pos.method') }, { kind: 'center', text: r.method, bold: true });
  if (r.card) rows.push({ kind: 'center', text: r.card });
  pair(t('receipt.pos.providerRef'), r.providerReference);
  pair(t('receipt.pos.authCode'), r.authCode);
  rows.push({ kind: 'divider' });
  pair(t('receipt.pos.purchase'), receiptMoney(r.amount, r.currency));
  rows.push({ kind: 'total', label: t('receipt.pos.totalPaid'), value: receiptMoney(r.amount, r.currency) }, { kind: 'divider' });
  rows.push({ kind: 'center', text: r.demo ? t('receipt.pos.statusDemo') : t('receipt.pos.statusApproved'), bold: true });
  rows.push({ kind: 'space' }, { kind: 'center', text: t('receipt.pos.thanks') }, { kind: 'center', text: t('receipt.pos.powered') });
  if (r.demo) rows.push({ kind: 'divider' }, { kind: 'banner', text: t('receipt.pos.demoBanner') }, { kind: 'center', text: t('receipt.pos.demoFooter') });
  return rows;
}

/** Plain-text receipt (sharing as text, and the PDF), wrapped to `cols` characters. */
export function receiptText(rows: ReceiptRow[], cols: number): string[] {
  const out: string[] = [];
  const center = (s: string) => wrap(s, cols).forEach((l) => out.push(' '.repeat(Math.max(0, Math.floor((cols - l.length) / 2))) + l));
  for (const row of rows) {
    switch (row.kind) {
      case 'banner':
      case 'title':
      case 'center':
      case 'heading':
        center(row.text);
        break;
      case 'pair':
      case 'total': {
        const label = row.kind === 'pair' ? `${row.label}:` : row.label;
        if (label.length + 1 + row.value.length <= cols) out.push(label + ' '.repeat(cols - label.length - row.value.length) + row.value);
        else {
          out.push(...wrap(label, cols));
          wrap(row.value, cols).forEach((l) => out.push(' '.repeat(cols - l.length) + l));
        }
        break;
      }
      case 'divider':
        out.push('-'.repeat(cols));
        break;
      case 'space':
        out.push('');
        break;
    }
  }
  return out;
}

function wrap(s: string, cols: number): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let w of words) {
    while (w.length > cols) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(w.slice(0, cols));
      w = w.slice(cols);
    }
    if (!line) line = w;
    else if (line.length + 1 + w.length <= cols) line += ` ${w}`;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

/** Thermal paper widths. Characters per line are the usual Font A widths for each roll. */
export const PAPER = { 58: { mm: 58, cols: 32 }, 80: { mm: 80, cols: 48 } } as const;
export type PaperWidth = keyof typeof PAPER;
