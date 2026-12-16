import type { Payment } from '@/api/schemas';
import { BUSINESS_WIDE_ROLES, can, canSeeTransactions, ROLE_PERMISSIONS } from '@/domain/roles';

import { canIssueReceipt } from '../payments/receipt';
import { pollInterval, presentPayment, presentSettlement, STATUS_GROUPS } from '../payments/status';
import { activeFilterCount, DEFAULT_FILTERS, toApiFilter } from '../transactions/filters';

const verified = { verified: true, verifiedAt: '2026-12-16T10:00:00Z', source: 'PROVIDER_CALLBACK' as const };
const unverified = { verified: false, verifiedAt: null, source: null };

function payment(over: Partial<Payment>): Payment {
  return {
    id: 'p1',
    reference: 'WLP-1',
    method: 'MOBILE_MONEY',
    provider: { id: 'mpesa-ke', name: 'M-Pesa' },
    amount: '1000',
    currency: 'KES',
    fee: null,
    net: null,
    status: 'INITIATED',
    settlementStatus: 'NOT_APPLICABLE',
    settlementId: null,
    branchId: 'b1',
    cashierId: 'e1',
    deviceId: null,
    description: null,
    customer: { name: null, phoneMasked: null, cardScheme: null, cardLast4: null },
    providerReference: null,
    acquirerReference: null,
    verification: unverified,
    failureCode: null,
    failureReason: null,
    qr: null,
    softposSession: null,
    linkId: null,
    refundedAmount: '0',
    refunds: [],
    timeline: [],
    expiresAt: null,
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
    sandbox: true,
    ...over,
  };
}

describe('payment status presentation', () => {
  it('shows Paid only when SUCCESSFUL and verified', () => {
    expect(presentPayment({ status: 'SUCCESSFUL', verification: verified }).key).toBe('paid');
    expect(presentPayment({ status: 'SUCCESSFUL', verification: unverified }).key).toBe('checking');
    expect(presentPayment({ status: 'PARTIALLY_REFUNDED', verification: unverified }).moneyReceived).toBe(false);
  });

  it('treats unknown statuses as Checking, never as paid or failed', () => {
    const p = presentPayment({ status: 'SOMETHING_NEW' as Payment['status'], verification: verified });
    expect(p.key).toBe('checking');
    expect(p.terminal).toBe(false);
  });

  it('maps each in-flight state to a non-terminal presentation', () => {
    for (const s of ['INITIATED', 'PROCESSING', 'AWAITING_CONFIRMATION', 'PENDING'] as const) {
      expect(presentPayment({ status: s, verification: unverified }).terminal).toBe(false);
    }
  });

  it('keeps polling until terminal, then stops', () => {
    const now = Date.parse('2026-12-16T10:00:10Z');
    expect(pollInterval(payment({ status: 'AWAITING_CONFIRMATION' }), now)).toBe(1500);
    expect(pollInterval(payment({ status: 'PENDING' }), now + 10 * 60_000)).toBe(15_000);
    expect(pollInterval(payment({ status: 'SUCCESSFUL', verification: verified }), now)).toBe(false);
    expect(pollInterval(payment({ status: 'FAILED' }), now)).toBe(false);
  });

  it('never presents scheduled or processing settlements as settled', () => {
    expect(presentSettlement('PENDING')?.key).not.toBe('settled');
    expect(presentSettlement('PROCESSING')?.key).not.toBe('settled');
    expect(presentSettlement('SETTLED')?.key).toBe('settled');
    expect(presentSettlement('NOT_APPLICABLE')).toBeNull();
  });
});

describe('receipts', () => {
  it('are issued only for verified, received payments', () => {
    expect(canIssueReceipt(payment({ status: 'SUCCESSFUL', verification: verified }))).toBe(true);
    expect(canIssueReceipt(payment({ status: 'SUCCESSFUL', verification: unverified }))).toBe(false);
    expect(canIssueReceipt(payment({ status: 'PENDING' }))).toBe(false);
    expect(canIssueReceipt(payment({ status: 'FAILED' }))).toBe(false);
  });
});

describe('transaction filters', () => {
  it('maps status groups and drops invalid custom dates', () => {
    const f = toApiFilter({ ...DEFAULT_FILTERS, period: 'custom', from: '2026-12-01', to: '12/15/2026', statusGroup: 'pending', q: '  4821 ' });
    expect(f).toMatchObject({ period: 'custom', from: '2026-12-01', status: STATUS_GROUPS.pending, q: '4821' });
    expect(f.to).toBeUndefined();
  });

  it('counts only dimension filters', () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, method: 'QR', branchId: 'b1', q: 'x' })).toBe(2);
  });
});

describe('role permissions', () => {
  it('cashiers accept payments and see only their own transactions', () => {
    const p = ROLE_PERMISSIONS.CASHIER;
    expect(can(p, 'ACCEPT_PAYMENTS')).toBe(true);
    expect(can(p, 'VIEW_OWN_TRANSACTIONS')).toBe(true);
    expect(can(p, 'VIEW_BRANCH_TRANSACTIONS')).toBe(false);
    expect(can(p, 'ISSUE_REFUNDS')).toBe(false);
  });

  it('only the owner can change settlement accounts', () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      expect([role, can(perms, 'MANAGE_SETTLEMENT_ACCOUNTS')]).toEqual([role, role === 'OWNER']);
    }
  });

  it('accountants reconcile but never accept payments', () => {
    expect(can(ROLE_PERMISSIONS.ACCOUNTANT, 'RECONCILE')).toBe(true);
    expect(can(ROLE_PERMISSIONS.ACCOUNTANT, 'ACCEPT_PAYMENTS')).toBe(false);
    expect(canSeeTransactions(ROLE_PERMISSIONS.ACCOUNTANT)).toBe(true);
  });

  it('business-wide roles exclude branch managers and cashiers', () => {
    expect(BUSINESS_WIDE_ROLES).not.toContain('BRANCH_MANAGER');
    expect(BUSINESS_WIDE_ROLES).not.toContain('CASHIER');
    expect(can(undefined, 'ACCEPT_PAYMENTS')).toBe(false);
  });
});
