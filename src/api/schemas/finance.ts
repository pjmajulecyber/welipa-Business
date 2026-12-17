import { z } from 'zod';

import { AmountSchema, CurrencySchema, IdSchema, IsoDateSchema } from './common';

const Total = z.object({ key: z.string(), label: z.string(), gross: AmountSchema, count: z.number().int() });
export type Breakdown = z.infer<typeof Total>;

export const DashboardSchema = z.object({
  currency: CurrencySchema,
  branchId: IdSchema.nullable(),
  asOf: IsoDateSchema,
  today: z.object({
    grossSales: AmountSchema,
    transactions: z.number().int(),
    successful: z.number().int(),
    pending: z.number().int(),
    pendingAmount: AmountSchema,
    failed: z.number().int(),
    /** Total of today's failed attempts (no money received). Optional for older backends. */
    failedAmount: AmountSchema.optional(),
    refunds: AmountSchema,
    refundCount: z.number().int(),
  }),
  /** Confirmed, net of fees, not yet paid out. Not in the merchant's bank yet. */
  awaitingSettlement: AmountSchema,
  /** Paid out to the settlement account. Null when the destination doesn't report it. */
  lastSettlement: z.object({ amount: AmountSchema, settledAt: IsoDateSchema, destination: z.string() }).nullable(),
  week: z.object({ gross: AmountSchema, count: z.number().int() }),
  month: z.object({ gross: AmountSchema, count: z.number().int() }),
  /** Last 7 days, oldest first. */
  daily: z.array(z.object({ date: z.string(), gross: AmountSchema, count: z.number().int() })),
  byMethod: z.array(Total),
});
export type Dashboard = z.infer<typeof DashboardSchema>;

export const ReportSchema = z.object({
  currency: CurrencySchema,
  from: z.string(),
  to: z.string(),
  totals: z.object({ gross: AmountSchema, fees: AmountSchema, refunds: AmountSchema, net: AmountSchema, count: z.number().int(), average: AmountSchema }),
  previous: z.object({ gross: AmountSchema, count: z.number().int() }),
  series: z.array(z.object({ date: z.string(), gross: AmountSchema, count: z.number().int() })),
  byBranch: z.array(Total),
  byCashier: z.array(Total),
  byMethod: z.array(Total),
  byProvider: z.array(Total),
  refunds: z.object({ count: z.number().int(), amount: AmountSchema }),
  settlements: z.array(z.object({ date: z.string(), net: AmountSchema })),
});
export type Report = z.infer<typeof ReportSchema>;

export const SettlementStatusValueSchema = z.enum(['PENDING', 'PROCESSING', 'SETTLED', 'FAILED', 'ON_HOLD']);
export type SettlementStatusValue = z.infer<typeof SettlementStatusValueSchema>;

export const SettlementSchema = z.object({
  id: IdSchema,
  reference: z.string(),
  periodStart: IsoDateSchema,
  periodEnd: IsoDateSchema,
  currency: CurrencySchema,
  gross: AmountSchema,
  fees: AmountSchema,
  refunds: AmountSchema,
  reversals: AmountSchema,
  /** gross − fees − refunds − reversals, computed by the backend ledger. */
  net: AmountSchema,
  status: SettlementStatusValueSchema,
  expectedAt: IsoDateSchema,
  settledAt: IsoDateSchema.nullable(),
  destination: z.object({ institution: z.string(), accountMasked: z.string() }),
  providerReference: z.string().nullable(),
  paymentCount: z.number().int(),
  note: z.string().nullable(),
  byMethod: z.array(Total),
});
export type Settlement = z.infer<typeof SettlementSchema>;

export const SettlementSummarySchema = z.object({
  currency: CurrencySchema,
  unsettled: AmountSchema,
  pending: AmountSchema,
  processing: AmountSchema,
  settledLast30: AmountSchema,
  onHold: AmountSchema,
  nextExpectedAt: IsoDateSchema.nullable(),
});
export type SettlementSummary = z.infer<typeof SettlementSummarySchema>;

export const ExceptionTypeSchema = z.enum([
  'UNMATCHED_WELIPA',
  'UNMATCHED_PROVIDER',
  'DUPLICATE',
  'MISSING_CONFIRMATION',
  'AMOUNT_MISMATCH',
  'SETTLEMENT_DISCREPANCY',
  'REVERSAL',
  'REFUND_DISCREPANCY',
]);
export type ExceptionType = z.infer<typeof ExceptionTypeSchema>;

export const ResolutionCodeSchema = z.enum(['PROVIDER_CORRECTED', 'REFUND_ISSUED', 'DUPLICATE_CONFIRMED', 'TIMING_DIFFERENCE', 'ESCALATED_TO_PROVIDER', 'OTHER']);
export type ResolutionCode = z.infer<typeof ResolutionCodeSchema>;

const RecordSide = z.object({ source: z.enum(['WELIPA', 'PROVIDER', 'ACQUIRER', 'SETTLEMENT']), reference: z.string(), amount: AmountSchema, status: z.string(), at: IsoDateSchema });

export const ReconExceptionSchema = z.object({
  id: IdSchema,
  type: ExceptionTypeSchema,
  status: z.enum(['OPEN', 'INVESTIGATING', 'RESOLVED']),
  currency: CurrencySchema,
  detectedAt: IsoDateSchema,
  paymentId: IdSchema.nullable(),
  settlementId: IdSchema.nullable(),
  branchId: IdSchema.nullable(),
  welipaRecord: RecordSide.nullable(),
  externalRecord: RecordSide.nullable(),
  /** external − welipa, when both sides exist. */
  difference: AmountSchema.nullable(),
  summary: z.string(),
  /** Append-only. Nothing is ever edited or removed. */
  audit: z.array(z.object({ at: IsoDateSchema, actor: z.string(), action: z.enum(['DETECTED', 'NOTE', 'STATUS_CHANGED', 'RESOLVED', 'REOPENED']), note: z.string().nullable() })),
  resolution: z.object({ code: ResolutionCodeSchema, note: z.string(), by: z.string(), at: IsoDateSchema }).nullable(),
});
export type ReconException = z.infer<typeof ReconExceptionSchema>;

export const ReconSummarySchema = z.object({
  from: z.string(),
  to: z.string(),
  lastRunAt: IsoDateSchema,
  totalRecords: z.number().int(),
  matched: z.number().int(),
  exceptions: z.number().int(),
  open: z.number().int(),
  investigating: z.number().int(),
  resolved: z.number().int(),
  byType: z.array(z.object({ type: ExceptionTypeSchema, count: z.number().int() })),
  sources: z.array(z.object({ source: z.enum(['WELIPA', 'PROVIDER', 'ACQUIRER', 'SETTLEMENT']), name: z.string(), records: z.number().int(), lastImportAt: IsoDateSchema })),
});
export type ReconSummary = z.infer<typeof ReconSummarySchema>;

export const ReconActionRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('NOTE'), note: z.string().min(3).max(500) }),
  z.object({ action: z.literal('INVESTIGATE'), note: z.string().max(500).nullable() }),
  z.object({ action: z.literal('RESOLVE'), code: ResolutionCodeSchema, note: z.string().min(5).max(500) }),
  z.object({ action: z.literal('REOPEN'), note: z.string().min(3).max(500) }),
]);
export type ReconActionRequest = z.infer<typeof ReconActionRequestSchema>;

export const NotificationSchema = z.object({
  id: IdSchema,
  kind: z.enum(['PAYMENT_SUCCESS', 'PAYMENT_FAILED', 'PAYMENT_PENDING', 'REFUND', 'SETTLEMENT', 'BRANCH', 'TEAM', 'SECURITY', 'RECONCILIATION', 'VERIFICATION']),
  title: z.string(),
  body: z.string(),
  at: IsoDateSchema,
  read: z.boolean(),
  target: z.object({ type: z.enum(['payment', 'settlement', 'exception', 'branch', 'employee', 'kyb']), id: z.string() }).nullable(),
});
export type AppNotification = z.infer<typeof NotificationSchema>;

export const NotificationSettingsSchema = z.object({
  pushEnabled: z.boolean(),
  paymentSuccess: z.boolean(),
  paymentFailed: z.boolean(),
  settlements: z.boolean(),
  reconciliation: z.boolean(),
  team: z.boolean(),
  security: z.literal(true),
});
export type NotificationSettings = z.infer<typeof NotificationSettingsSchema>;
