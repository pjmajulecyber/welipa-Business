import type { Payment } from '@/api/schemas';
import i18n from '@/i18n';
import { buildTextPdf, pdfBase64 } from '@/lib/pdf';

import { receiptHtml } from '../receipt/html';
import { receiptFromDemo, receiptFromPayment, receiptMoney, receiptRows, receiptText, type ReceiptRow } from '../receipt/model';
import { receiptPdf } from '../receipt/output';
import { checkDemoAmount, demoReference, makeDemoTransaction } from '../tapdemo/engine';

const t = i18n.t.bind(i18n);
const verified = { verified: true, verifiedAt: '2026-12-16T11:04:05Z', source: 'ACQUIRER_RESPONSE' as const };
const ctx = { merchant: undefined, branch: undefined, cashier: 'Amina W.', terminalId: 'DEV-1' };
const demoCtx = { merchantName: 'Savanna Coffee', branchName: 'CBD', location: 'Moi Ave, Nairobi', phone: '+254 700 000 000', cashierName: 'Amina W.' };

function payment(over: Partial<Payment>): Payment {
  return {
    id: 'p1', reference: 'WLP-1', method: 'CARD_SOFTPOS', provider: null, amount: '2000', currency: 'KES', fee: null, net: null,
    status: 'SUCCESSFUL', settlementStatus: 'AWAITING_SETTLEMENT', settlementId: null, branchId: 'b1', cashierId: 'e1', deviceId: null,
    description: null, customer: { name: null, phoneMasked: null, cardScheme: 'VISA', cardLast4: '4242' }, providerReference: null,
    acquirerReference: 'AUTH12345', verification: verified, failureCode: null, failureReason: null, qr: null, softposSession: null,
    linkId: null, refundedAmount: '0', refunds: [], timeline: [], expiresAt: null, createdAt: '2026-12-16T11:03:00Z',
    updatedAt: '2026-12-16T11:04:05Z', sandbox: false, ...over,
  } as Payment;
}

const texts = (rows: ReceiptRow[]) => rows.map((r) => ('text' in r ? r.text : 'value' in r ? `${r.label}=${r.value}` : r.kind));

describe('POS receipt', () => {
  it('formats amounts with two decimals', () => {
    expect(receiptMoney('2000', 'KES')).toBe('KES 2,000.00');
    expect(receiptMoney('1234567.5', 'KES')).toBe('KES 1,234,567.50');
  });

  it('is never issued for an unconfirmed payment', () => {
    expect(() => receiptFromPayment(payment({ status: 'PROCESSING', verification: { verified: false, verifiedAt: null, source: null } }), ctx, t)).toThrow();
    expect(() => receiptFromPayment(payment({ verification: { verified: false, verifiedAt: null, source: null } }), ctx, t)).toThrow();
    expect(() => receiptFromPayment(payment({ status: 'FAILED' }), ctx, t)).toThrow();
  });

  it('shows APPROVED, the masked card and the acquirer auth code for a verified card payment', () => {
    const rows = texts(receiptRows(receiptFromPayment(payment({}), ctx, t), t));
    expect(rows).toContain('PAYMENT RECEIPT');
    expect(rows).toContain('CUSTOMER COPY');
    expect(rows).toContain('STATUS: APPROVED');
    expect(rows).toContain('VISA **** 4242');
    expect(rows).toContain('Auth code=AUTH12345');
    expect(rows).toContain('TOTAL PAID=KES 2,000.00');
    expect(rows.join(' ')).not.toMatch(/invoice|DEMO/i);
  });

  it('marks demo receipts as DEMO and invents no card or authorisation data', () => {
    const d = makeDemoTransaction('2000', 'APPROVED', demoCtx, new Date('2026-12-16T09:00:00Z'), () => 0.1);
    const rows = texts(receiptRows(receiptFromDemo(d, t), t));
    expect(rows[0]).toBe('*** DEMO MODE ***');
    expect(rows).toContain('STATUS: APPROVED (DEMO)');
    expect(rows.join(' ')).not.toMatch(/Auth code|\*\*\*\* \d{4}|STATUS: APPROVED$/m);
    expect(rows).toContain(`Transaction=${d.reference}`);
    expect(rows).toContain('Terminal=DEMO-001');
  });

  it('gives no receipt for a declined demo', () => {
    const d = makeDemoTransaction('2000', 'DECLINED', demoCtx);
    expect(() => receiptFromDemo(d, t)).toThrow();
  });

  it('wraps plain text to the roll width', () => {
    const d = makeDemoTransaction('2000', 'APPROVED', demoCtx);
    const rows = receiptRows(receiptFromDemo(d, t), t);
    for (const cols of [32, 48]) for (const line of receiptText(rows, cols)) expect(line.length).toBeLessThanOrEqual(cols);
  });

  it('prints a receipt-only document sized to the paper', () => {
    const d = makeDemoTransaction('2000', 'APPROVED', demoCtx);
    const rows = receiptRows(receiptFromDemo(d, t), t);
    expect(receiptHtml(rows, 58, 'x')).toContain('size: 58mm auto');
    expect(receiptHtml(rows, 80, 'x')).toContain('size: 80mm auto');
    expect(receiptHtml([{ kind: 'center', text: '<b>' }], 80, 'x')).toContain('&lt;b&gt;');
  });

  it('writes a structurally valid PDF', () => {
    const d = makeDemoTransaction('2000', 'APPROVED', demoCtx);
    const pdf = receiptPdf(receiptRows(receiptFromDemo(d, t), t), 80, 'Receipt');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    const xref = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
    // Every object offset in the xref table points at "<n> 0 obj".
    const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    offsets.forEach((o, i) => expect(pdf.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    expect(pdf).toContain('(TOTAL PAID');
    expect(pdfBase64('Man')).toBe('TWFu');
    expect(pdfBase64('Ma')).toBe('TWE=');
    expect(buildTextPdf([{ text: 'a(b)\\c' }], { widthMm: 80, fontSize: 9 })).toContain('(a\\(b\\)\\\\c) Tj');
  });
});

describe('Tap to Pay demo', () => {
  it('validates the amount', () => {
    expect(checkDemoAmount('')).toEqual({ ok: false, reason: 'empty' });
    expect(checkDemoAmount('5')).toEqual({ ok: false, reason: 'min' });
    expect(checkDemoAmount('999999')).toEqual({ ok: false, reason: 'max' });
    expect(checkDemoAmount('2000').ok).toBe(true);
  });

  it('generates DEMO references that cannot pass for real ones', () => {
    expect(demoReference(new Date('2026-12-16T22:30:00Z'), () => 0)).toBe('DEMO-261217-AAAA');
  });

  it('always marks results as demo', () => {
    const d = makeDemoTransaction('2000', 'APPROVED', demoCtx);
    expect(d.demo).toBe(true);
    expect(d.reference.startsWith('DEMO-')).toBe(true);
  });
});
