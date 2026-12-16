import type { PaymentFilter, Period } from '@/api/schemas';

import { STATUS_GROUPS } from '../payments/status';

export type TxFilters = {
  period: Period;
  from: string;
  to: string;
  method: string | null;
  providerId: string | null;
  branchId: string | null;
  cashierId: string | null;
  statusGroup: keyof typeof STATUS_GROUPS | null;
  settlementStatus: string | null;
  q: string;
};

export const DEFAULT_FILTERS: TxFilters = { period: '7d', from: '', to: '', method: null, providerId: null, branchId: null, cashierId: null, statusGroup: null, settlementStatus: null, q: '' };

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Turns screen filters into the API filter. Invalid custom dates are dropped, never guessed. */
export function toApiFilter(f: TxFilters): PaymentFilter {
  const out: PaymentFilter = { period: f.period, limit: 30 };
  if (f.period === 'custom') {
    if (DATE_RE.test(f.from)) out.from = f.from;
    if (DATE_RE.test(f.to)) out.to = f.to;
  }
  if (f.method) out.method = f.method;
  if (f.providerId) out.providerId = f.providerId;
  if (f.branchId) out.branchId = f.branchId;
  if (f.cashierId) out.cashierId = f.cashierId;
  if (f.statusGroup) out.status = STATUS_GROUPS[f.statusGroup];
  if (f.settlementStatus) out.settlementStatus = f.settlementStatus;
  const q = f.q.trim();
  if (q) out.q = q;
  return out;
}

/** Number of filters beyond the period and search, for the "Filters (n)" button. */
export function activeFilterCount(f: TxFilters): number {
  return [f.method, f.providerId, f.branchId, f.cashierId, f.statusGroup, f.settlementStatus].filter(Boolean).length;
}
