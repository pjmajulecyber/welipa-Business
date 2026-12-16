import { z } from 'zod';

import { AmountSchema, CurrencySchema, IdSchema, IsoDateSchema } from './common';
import { PhoneE164Schema } from './auth';
import { PaymentMethodSchema } from './merchant';

/**
 * Lifecycle of a payment in the Welipa Payment Engine.
 *
 * SUCCESSFUL is set only by the backend after it has verified the provider's or acquirer's
 * confirmation (callback signature + status query). A successful API call to start a payment
 * never means the customer has paid.
 */
export const PaymentStatusSchema = z.enum([
  'INITIATED',
  'PROCESSING',
  'AWAITING_CONFIRMATION',
  'PENDING',
  'SUCCESSFUL',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'REVERSED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const SettlementStatusSchema = z.enum(['NOT_APPLICABLE', 'UNSETTLED', 'PENDING', 'PROCESSING', 'SETTLED', 'FAILED', 'ON_HOLD']);
export type SettlementStatus = z.infer<typeof SettlementStatusSchema>;

export const TimelineEntrySchema = z.object({
  status: z.string(),
  at: IsoDateSchema,
  source: z.enum(['WELIPA', 'PROVIDER', 'ACQUIRER', 'CASHIER', 'SYSTEM']),
  note: z.string().nullable(),
});
export type TimelineEntry = z.infer<typeof TimelineEntrySchema>;

export const RefundSchema = z.object({
  id: IdSchema,
  paymentId: IdSchema,
  amount: AmountSchema,
  currency: CurrencySchema,
  reason: z.string(),
  status: z.enum(['REQUESTED', 'PROCESSING', 'COMPLETED', 'FAILED']),
  requestedBy: IdSchema,
  providerReference: z.string().nullable(),
  createdAt: IsoDateSchema,
  completedAt: IsoDateSchema.nullable(),
});
export type Refund = z.infer<typeof RefundSchema>;

export const PaymentSchema = z.object({
  id: IdSchema,
  /** Internal Welipa reference shown on receipts. */
  reference: z.string(),
  method: PaymentMethodSchema,
  provider: z.object({ id: IdSchema, name: z.string() }).nullable(),
  amount: AmountSchema,
  currency: CurrencySchema,
  /** Known once the provider/acquirer has confirmed. */
  fee: AmountSchema.nullable(),
  net: AmountSchema.nullable(),
  status: PaymentStatusSchema,
  settlementStatus: SettlementStatusSchema,
  settlementId: IdSchema.nullable(),
  branchId: IdSchema,
  cashierId: IdSchema,
  deviceId: IdSchema.nullable(),
  description: z.string().nullable(),
  customer: z.object({
    name: z.string().nullable(),
    phoneMasked: z.string().nullable(),
    cardScheme: z.enum(['VISA', 'MASTERCARD', 'OTHER']).nullable(),
    cardLast4: z.string().regex(/^\d{4}$/).nullable(),
  }),
  providerReference: z.string().nullable(),
  acquirerReference: z.string().nullable(),
  verification: z.object({
    verified: z.boolean(),
    verifiedAt: IsoDateSchema.nullable(),
    source: z.enum(['PROVIDER_CALLBACK', 'STATUS_QUERY', 'ACQUIRER_RESPONSE']).nullable(),
  }),
  failureCode: z.string().nullable(),
  failureReason: z.string().nullable(),
  /** Dynamic QR only. */
  qr: z.object({ payload: z.string(), scheme: z.enum(['KE_QR', 'TANQR', 'WELIPA']) }).nullable(),
  /** Card only: opaque session for the certified SoftPOS SDK. Never card data. */
  softposSession: z.string().nullable(),
  linkId: IdSchema.nullable(),
  refundedAmount: AmountSchema,
  refunds: z.array(RefundSchema),
  timeline: z.array(TimelineEntrySchema),
  expiresAt: IsoDateSchema.nullable(),
  createdAt: IsoDateSchema,
  updatedAt: IsoDateSchema,
  /** Mock only: true when no real money can move. */
  sandbox: z.boolean(),
});
export type Payment = z.infer<typeof PaymentSchema>;

const base = { amount: AmountSchema, currency: CurrencySchema, branchId: IdSchema, description: z.string().max(140).nullable() };

export const CreatePaymentRequestSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('MOBILE_MONEY'), providerId: IdSchema, customerPhone: PhoneE164Schema, ...base }),
  z.object({ method: z.literal('CARD_SOFTPOS'), ...base }),
  z.object({ method: z.literal('QR'), expiresInSeconds: z.number().int().min(60).max(3600), ...base }),
]);
export type CreatePaymentRequest = z.infer<typeof CreatePaymentRequestSchema>;

/** What the certified SoftPOS SDK hands back after a tap: an opaque, signed token. Never PAN/CVV/PIN. */
export const SoftPosResultSchema = z.object({ sdkResultToken: z.string().min(1) });
export type SoftPosResult = z.infer<typeof SoftPosResultSchema>;

export const RefundRequestSchema = z.object({ amount: AmountSchema, reason: z.string().min(3).max(200) });
export type RefundRequest = z.infer<typeof RefundRequestSchema>;

export const PeriodSchema = z.enum(['today', 'yesterday', '7d', '30d', 'custom']);
export type Period = z.infer<typeof PeriodSchema>;

export type PaymentFilter = {
  period?: Period;
  /** YYYY-MM-DD in the merchant's time zone, for period=custom. */
  from?: string;
  to?: string;
  method?: string;
  providerId?: string;
  branchId?: string;
  cashierId?: string;
  status?: string;
  settlementStatus?: string;
  q?: string;
  linkId?: string;
  cursor?: string;
  limit?: number;
};

export const StaticQrSchema = z.object({
  branchId: IdSchema,
  merchantName: z.string(),
  tillLabel: z.string().nullable(),
  payload: z.string(),
  scheme: z.enum(['KE_QR', 'TANQR', 'WELIPA']),
  sandbox: z.boolean(),
});
export type StaticQr = z.infer<typeof StaticQrSchema>;

export const PaymentLinkStatusSchema = z.enum(['ACTIVE', 'PAID', 'EXPIRED', 'CANCELLED']);
export type PaymentLinkStatus = z.infer<typeof PaymentLinkStatusSchema>;

export const PaymentLinkSchema = z.object({
  id: IdSchema,
  url: z.string(),
  amount: AmountSchema,
  currency: CurrencySchema,
  description: z.string(),
  branchId: IdSchema,
  customerName: z.string().nullable(),
  customerPhoneMasked: z.string().nullable(),
  status: PaymentLinkStatusSchema,
  expiresAt: IsoDateSchema,
  createdAt: IsoDateSchema,
  createdBy: IdSchema,
  paidAt: IsoDateSchema.nullable(),
  paymentIds: z.array(IdSchema),
  allowedMethods: z.array(PaymentMethodSchema),
  sandbox: z.boolean(),
});
export type PaymentLink = z.infer<typeof PaymentLinkSchema>;

export const CreatePaymentLinkRequestSchema = z.object({
  amount: AmountSchema,
  currency: CurrencySchema,
  description: z.string().min(2).max(140),
  branchId: IdSchema,
  customerName: z.string().nullable(),
  customerPhone: PhoneE164Schema.nullable(),
  expiresInHours: z.number().int().min(1).max(24 * 30),
});
export type CreatePaymentLinkRequest = z.infer<typeof CreatePaymentLinkRequestSchema>;
