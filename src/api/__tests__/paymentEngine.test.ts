import { isApiError } from '@/api/errors';
import { settlementTotals } from '@/api/mock/engine';
import { makeTestClient, testClock } from '@/test/mockApi';

const S = 1000;
const mm = (amount = '1500') => ({ method: 'MOBILE_MONEY' as const, providerId: 'mpesa-ke', customerPhone: '+254712000111', amount, currency: 'KES', branchId: 'b-westlands', description: null });

async function code(p: Promise<unknown>) {
  try {
    await p;
    return 'OK';
  } catch (e) {
    return isApiError(e) ? e.code : 'THROWN';
  }
}

describe('Payment initiation', () => {
  it('a successful request does not mean the payment succeeded', async () => {
    const clock = testClock();
    const { api } = await makeTestClient({ now: clock.now });
    const p = await api.createPayment(mm(), 'k1');
    expect(p.status).toBe('INITIATED');
    expect(p.verification.verified).toBe(false);
    expect(p.fee).toBeNull();

    clock.advance(3 * S);
    expect((await api.getPayment(p.id)).status).toBe('AWAITING_CONFIRMATION');

    // Callback received but not yet verified: still not successful.
    clock.advance(6.5 * S);
    const mid = await api.getPayment(p.id);
    expect(mid.status).toBe('AWAITING_CONFIRMATION');
    expect(mid.verification.verified).toBe(false);

    clock.advance(2 * S);
    const done = await api.getPayment(p.id);
    expect(done.status).toBe('SUCCESSFUL');
    expect(done.verification).toMatchObject({ verified: true, source: 'PROVIDER_CALLBACK' });
    expect(done.fee).not.toBeNull();
    expect(done.settlementStatus).toBe('UNSETTLED');
  });

  it('the same Idempotency-Key returns the same payment; a different body is refused', async () => {
    const { api, db } = await makeTestClient();
    const before = db.payments.length;
    const a = await api.createPayment(mm(), 'same-key');
    const b = await api.createPayment(mm(), 'same-key');
    expect(b.id).toBe(a.id);
    expect(db.payments.length).toBe(before + 1);
    expect(await code(api.createPayment(mm('2000'), 'same-key'))).toBe('CONFLICT');
  });

  it('rejects amounts outside limits and non-Kenyan numbers', async () => {
    const { api } = await makeTestClient();
    expect(await code(api.createPayment(mm('5'), 'k-low'))).toBe('LIMIT_EXCEEDED');
    expect(await code(api.createPayment({ ...mm(), customerPhone: '+255754123456' }, 'k-tz'))).toBe('INVALID_PHONE');
  });

  it('only sends success notifications after verification', async () => {
    const clock = testClock();
    const { api } = await makeTestClient({ now: clock.now });
    const p = await api.createPayment(mm(), 'k-n');
    clock.advance(9.5 * S);
    await api.getPayment(p.id);
    expect((await api.listNotifications()).some((n) => n.kind === 'PAYMENT_SUCCESS' && n.target?.id === p.id)).toBe(false);
    clock.advance(2 * S);
    await api.getPayment(p.id);
    expect((await api.listNotifications()).some((n) => n.kind === 'PAYMENT_SUCCESS' && n.target?.id === p.id)).toBe(true);
  });
});

describe('Provider outcomes', () => {
  it('duplicate callbacks are recorded once and do not double count', async () => {
    const clock = testClock();
    const { api } = await makeTestClient({ now: clock.now, scenario: 'duplicate_callback' });
    const p = await api.createPayment(mm(), 'k-dup');
    clock.advance(20 * S);
    const done = await api.getPayment(p.id);
    expect(done.status).toBe('SUCCESSFUL');
    expect(done.timeline.filter((e) => e.status === 'SUCCESSFUL' && e.note === 'Confirmation verified')).toHaveLength(1);
    expect(done.timeline.some((e) => /Duplicate confirmation/.test(e.note ?? ''))).toBe(true);
    const list = await api.listPayments({ q: done.reference });
    expect(list.items).toHaveLength(1);
  });

  it('a declined request fails with a reason and is never settled', async () => {
    const clock = testClock();
    const { api } = await makeTestClient({ now: clock.now, scenario: 'customer_declined' });
    const p = await api.createPayment(mm(), 'k-dec');
    clock.advance(10 * S);
    const done = await api.getPayment(p.id);
    expect(done.status).toBe('FAILED');
    expect(done.failureReason).toBeTruthy();
    expect(done.settlementStatus).toBe('NOT_APPLICABLE');
  });

  it('a lost callback leaves the payment PENDING until a status query confirms it', async () => {
    const clock = testClock();
    const { api } = await makeTestClient({ now: clock.now, scenario: 'timeout_pending' });
    const p = await api.createPayment(mm(), 'k-pend');
    clock.advance(35 * S);
    expect((await api.getPayment(p.id)).status).toBe('PENDING');
    const after = await api.requeryPayment(p.id);
    clock.advance(2 * S);
    const done = await api.getPayment(after.id);
    expect(done.status).toBe('SUCCESSFUL');
    expect(done.verification.source).toBe('STATUS_QUERY');
  });

  it('does not start a request when the provider is down', async () => {
    const { api } = await makeTestClient({ scenario: 'provider_unavailable' });
    expect(await code(api.createPayment(mm(), 'k-down'))).toBe('PROVIDER_UNAVAILABLE');
  });

  it('card payments succeed only after the SDK result is verified with the acquirer', async () => {
    const clock = testClock();
    const { api, db } = await makeTestClient({ now: clock.now });
    const dev = db.devices.find((d) => d.id === 'dev-local-test');
    if (dev) dev.softpos = 'ACTIVE';
    const p = await api.createPayment({ method: 'CARD_SOFTPOS', amount: '2400', currency: 'KES', branchId: 'b-westlands', description: null }, 'k-card');
    expect(p.status).toBe('INITIATED');
    expect(p.softposSession).toBeTruthy();
    const r = await api.submitSoftPosResult(p.id, { sdkResultToken: 'demo-sdk.VISA.4242' });
    expect(r.status).toBe('PROCESSING');
    // Submitting twice never charges twice.
    await api.submitSoftPosResult(p.id, { sdkResultToken: 'demo-sdk.VISA.4242' });
    clock.advance(3 * S);
    const done = await api.getPayment(p.id);
    expect(done.status).toBe('SUCCESSFUL');
    expect(done.customer).toMatchObject({ cardScheme: 'VISA', cardLast4: '4242' });
    expect(JSON.stringify(done)).not.toMatch(/\d{12,19}/); // no PAN anywhere
  });

  it('refuses Tap to Pay on a device the SoftPOS partner has not activated', async () => {
    const { api } = await makeTestClient();
    expect(await code(api.createPayment({ method: 'CARD_SOFTPOS', amount: '2400', currency: 'KES', branchId: 'b-westlands', description: null }, 'k-card2'))).toBe('DEVICE_NOT_ELIGIBLE');
  });
});

describe('Refunds', () => {
  it('cannot refund more than was paid, including refunds still processing', async () => {
    const clock = testClock();
    const { api } = await makeTestClient({ now: clock.now });
    const p = await api.createPayment(mm('1000'), 'k-r');
    clock.advance(15 * S);
    expect((await api.getPayment(p.id)).status).toBe('SUCCESSFUL');
    await api.refundPayment(p.id, { amount: '600', reason: 'Item returned' }, 'r1');
    expect(await code(api.refundPayment(p.id, { amount: '500', reason: 'Item returned' }, 'r2'))).toBe('REFUND_EXCEEDS_AMOUNT');
    // Same key replays, no second refund.
    await api.refundPayment(p.id, { amount: '600', reason: 'Item returned' }, 'r1');
    clock.advance(7 * S);
    const after = await api.getPayment(p.id);
    expect(after.status).toBe('PARTIALLY_REFUNDED');
    expect(after.refundedAmount).toBe('600');
    expect(after.refunds).toHaveLength(1);
  });

  it('refuses refunds on payments that did not complete', async () => {
    const clock = testClock();
    const { api } = await makeTestClient({ now: clock.now, scenario: 'customer_declined' });
    const p = await api.createPayment(mm(), 'k-rf');
    clock.advance(10 * S);
    expect(await code(api.refundPayment(p.id, { amount: '100', reason: 'Test refund' }, 'r3'))).toBe('REFUND_NOT_ALLOWED');
  });
});

describe('Permissions', () => {
  it('a cashier only sees their own payments and cannot manage settlement accounts', async () => {
    const { api } = await makeTestClient({ phone: '+254733000444' }); // Brian, Westlands cashier
    const list = await api.listPayments({ limit: 500 });
    expect(list.items.length).toBeGreaterThan(0);
    expect(list.items.every((p) => p.cashierId === 'e-brian')).toBe(true);
    expect(await code(api.addSettlementAccount({ kind: 'BANK', institution: 'Fake Bank', accountName: 'Me', accountNumber: '12345678' }))).toBe('FORBIDDEN');
    expect(await code(api.listSettlementAccounts())).toBe('FORBIDDEN');
    expect(await code(api.listEmployees())).toBe('FORBIDDEN');
    expect(await code(api.refundPayment(list.items[0]?.id ?? '', { amount: '10', reason: 'Nope' }, 'rx'))).toBe('FORBIDDEN');
  });

  it('a cashier cannot take payments for a branch they are not assigned to', async () => {
    const { api } = await makeTestClient({ phone: '+254733000444' });
    expect(await code(api.createPayment({ ...mm(), branchId: 'b-cbd' }, 'k-b'))).toBe('FORBIDDEN');
  });

  it('a branch manager sees only their branch', async () => {
    const { api } = await makeTestClient({ phone: '+254722000333' }); // Amina, CBD
    const list = await api.listPayments({ limit: 500 });
    expect(list.items.every((p) => p.branchId === 'b-cbd')).toBe(true);
    expect((await api.listBranches()).map((b) => b.id)).toEqual(['b-cbd']);
  });

  it('suspended staff cannot sign in', async () => {
    await expect(makeTestClient({ phone: '+254733000123' })).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED' });
  });
});

describe('Settlements', () => {
  it('net = gross − fees − refunds − reversals, and pending/failed payments are excluded', () => {
    const t = settlementTotals([
      { status: 'SUCCESSFUL', amount: '1000', fee: '5.50', refundedAmount: '0' },
      { status: 'PARTIALLY_REFUNDED', amount: '2000', fee: '11.00', refundedAmount: '500' },
      { status: 'REVERSED', amount: '300', fee: '1.65', refundedAmount: '0' },
      { status: 'PENDING', amount: '9999', fee: null, refundedAmount: '0' },
      { status: 'FAILED', amount: '8888', fee: null, refundedAmount: '0' },
    ]);
    expect(t).toEqual({ gross: '3300.00', fees: '16.50', refunds: '500.00', reversals: '300.00', net: '2483.50' });
  });

  it('every seeded settlement satisfies the same identity', async () => {
    const { api } = await makeTestClient();
    const page = await api.listSettlements();
    for (const s of page.items) {
      const expected = Number(s.gross) - Number(s.fees) - Number(s.refunds) - Number(s.reversals);
      expect(Number(s.net)).toBeCloseTo(expected, 2);
    }
  });

  it('awaiting settlement is not counted as settled', async () => {
    const { api } = await makeTestClient();
    const d = await api.getDashboard(null);
    const s = await api.getSettlementSummary();
    expect(Number(d.awaitingSettlement)).toBeGreaterThan(0);
    expect(s.settledLast30).not.toBe(d.awaitingSettlement);
  });
});

describe('Reconciliation', () => {
  it('resolving an exception appends to the audit trail and never edits the payment', async () => {
    const { api, db } = await makeTestClient();
    const before = JSON.stringify(db.payments.find((p) => p.id === db.exceptions.find((x) => x.id === 'x-amount')?.paymentId));
    const x = await api.getReconException('x-amount');
    const auditLen = x.audit.length;
    await api.actOnReconException('x-amount', { action: 'NOTE', note: 'Called M-Pesa support' });
    const resolved = await api.actOnReconException('x-amount', { action: 'RESOLVE', code: 'PROVIDER_CORRECTED', note: 'Provider corrected the statement' });
    expect(resolved.status).toBe('RESOLVED');
    expect(resolved.audit).toHaveLength(auditLen + 2);
    expect(resolved.audit.slice(0, auditLen)).toEqual(x.audit);
    const after = JSON.stringify(db.payments.find((p) => p.id === resolved.paymentId));
    expect(after).toBe(before);
    expect(await code(api.actOnReconException('x-amount', { action: 'RESOLVE', code: 'OTHER', note: 'again please' }))).toBe('CONFLICT');
  });

  it('cashiers cannot reach reconciliation', async () => {
    const { api } = await makeTestClient({ phone: '+254733000444' });
    expect(await code(api.getReconSummary())).toBe('FORBIDDEN');
  });
});
