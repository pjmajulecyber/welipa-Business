import { z } from 'zod';

import { CurrencySchema, IdSchema, IsoDateSchema } from './common';

export const MarketSchema = z.enum(['KE', 'TZ']);
export type Market = z.infer<typeof MarketSchema>;

export const KybStatusSchema = z.enum(['UNVERIFIED', 'UNDER_REVIEW', 'VERIFIED', 'RESTRICTED', 'SUSPENDED']);
export type KybStatus = z.infer<typeof KybStatusSchema>;

export const BusinessCategorySchema = z.enum(['RETAIL', 'RESTAURANT', 'SUPERMARKET', 'PHARMACY', 'HOTEL', 'ECOMMERCE', 'SERVICES', 'OTHER']);
export type BusinessCategory = z.infer<typeof BusinessCategorySchema>;

export const MerchantSchema = z.object({
  id: IdSchema,
  legalName: z.string(),
  tradingName: z.string(),
  registrationNumber: z.string().nullable(),
  taxId: z.string().nullable(),
  category: BusinessCategorySchema,
  country: MarketSchema,
  currency: CurrencySchema,
  timeZone: z.string(),
  address: z.string(),
  city: z.string(),
  contactPhone: z.string(),
  contactEmail: z.string().nullable(),
  ownerName: z.string(),
  kybStatus: KybStatusSchema,
  /** Shown when RESTRICTED, SUSPENDED or more information is needed. */
  kybNote: z.string().nullable(),
  createdAt: IsoDateSchema,
});
export type Merchant = z.infer<typeof MerchantSchema>;

export const CreateMerchantRequestSchema = z.object({
  legalName: z.string().min(2),
  tradingName: z.string().min(2),
  category: BusinessCategorySchema,
  country: MarketSchema,
  city: z.string().min(2),
  address: z.string().min(2),
  ownerFirstName: z.string().min(1),
  ownerLastName: z.string().min(1),
});
export type CreateMerchantRequest = z.infer<typeof CreateMerchantRequestSchema>;

export const UpdateMerchantRequestSchema = z
  .object({ tradingName: z.string().min(2), registrationNumber: z.string(), taxId: z.string(), address: z.string(), city: z.string(), contactEmail: z.string().nullable() })
  .partial();
export type UpdateMerchantRequest = z.infer<typeof UpdateMerchantRequestSchema>;

export const KybDocumentTypeSchema = z.enum(['CERTIFICATE_OF_INCORPORATION', 'BUSINESS_PERMIT', 'TAX_CERTIFICATE', 'OWNER_ID', 'PROOF_OF_ADDRESS']);
export type KybDocumentType = z.infer<typeof KybDocumentTypeSchema>;

export const KybSchema = z.object({
  status: KybStatusSchema,
  documents: z.array(
    z.object({
      type: KybDocumentTypeSchema,
      status: z.enum(['MISSING', 'SUBMITTED', 'ACCEPTED', 'REJECTED']),
      note: z.string().nullable(),
      submittedAt: IsoDateSchema.nullable(),
    }),
  ),
  /** Additional information the compliance team asked for. */
  requests: z.array(z.object({ id: IdSchema, message: z.string(), createdAt: IsoDateSchema, answered: z.boolean() })),
  submittedAt: IsoDateSchema.nullable(),
  reviewedAt: IsoDateSchema.nullable(),
});
export type Kyb = z.infer<typeof KybSchema>;

export const KybDocumentUploadSchema = z.object({ type: KybDocumentTypeSchema, uri: z.string().min(1), fileName: z.string().nullable() });
export type KybDocumentUpload = z.infer<typeof KybDocumentUploadSchema>;

export const PaymentMethodSchema = z.enum(['MOBILE_MONEY', 'CARD_SOFTPOS', 'QR', 'PAYMENT_LINK']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const BranchSchema = z.object({
  id: IdSchema,
  name: z.string(),
  address: z.string(),
  city: z.string(),
  country: MarketSchema,
  phone: z.string().nullable(),
  managerId: IdSchema.nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE']),
  /** Payment methods the owner switched on for this branch (still subject to approval). */
  enabledMethods: z.array(PaymentMethodSchema),
  /** Masked collection identifier, e.g. an M-Pesa till. */
  tillLabel: z.string().nullable(),
  createdAt: IsoDateSchema,
});
export type Branch = z.infer<typeof BranchSchema>;

export const BranchInputSchema = z.object({
  name: z.string().min(2),
  address: z.string().min(2),
  city: z.string().min(2),
  phone: z.string().nullable(),
  managerId: IdSchema.nullable(),
  enabledMethods: z.array(PaymentMethodSchema),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});
export type BranchInput = z.infer<typeof BranchInputSchema>;

/**
 * What can actually be offered at the till right now. Computed by the backend from merchant
 * approval (KYB), provider contracts, branch settings, device eligibility and the user's role.
 */
export const MethodAvailabilitySchema = z.object({
  method: PaymentMethodSchema,
  available: z.boolean(),
  /** Machine reason when unavailable. */
  reason: z.enum(['KYB_REQUIRED', 'NOT_APPROVED', 'BRANCH_DISABLED', 'DEVICE_NOT_ELIGIBLE', 'INTEGRATION_PENDING', 'NO_PERMISSION', 'PROVIDER_DOWN']).nullable(),
  /** True while the integration is a sandbox/demo and cannot move real money. */
  sandbox: z.boolean(),
  providers: z.array(z.object({ id: IdSchema, name: z.string(), available: z.boolean(), note: z.string().nullable() })),
});
export type MethodAvailability = z.infer<typeof MethodAvailabilitySchema>;

export const CapabilitiesSchema = z.object({
  branchId: IdSchema.nullable(),
  deviceId: IdSchema,
  currency: CurrencySchema,
  methods: z.array(MethodAvailabilitySchema),
  limits: z.object({ minAmount: z.string(), maxAmount: z.string() }),
});
export type Capabilities = z.infer<typeof CapabilitiesSchema>;

export const SettlementAccountSchema = z.object({
  id: IdSchema,
  kind: z.enum(['BANK', 'MOBILE_MONEY']),
  institution: z.string(),
  accountName: z.string(),
  accountMasked: z.string(),
  primary: z.boolean(),
  status: z.enum(['VERIFIED', 'PENDING_VERIFICATION', 'REJECTED']),
  schedule: z.enum(['DAILY', 'WEEKLY']),
  createdAt: IsoDateSchema,
});
export type SettlementAccount = z.infer<typeof SettlementAccountSchema>;

export const AddSettlementAccountRequestSchema = z.object({
  kind: z.enum(['BANK', 'MOBILE_MONEY']),
  institution: z.string().min(2),
  accountName: z.string().min(2),
  accountNumber: z.string().regex(/^[0-9+ ]{6,20}$/),
});
export type AddSettlementAccountRequest = z.infer<typeof AddSettlementAccountRequestSchema>;
