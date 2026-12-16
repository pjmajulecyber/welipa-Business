import { z } from 'zod';

import { IdSchema, IsoDateSchema } from './common';
import { PhoneE164Schema } from './auth';

/**
 * Permissions are decided by the backend and returned on `GET /me`. The app only uses them to
 * hide or disable actions; every endpoint enforces them again.
 */
export const PermissionSchema = z.enum([
  'ACCEPT_PAYMENTS',
  'VIEW_OWN_TRANSACTIONS',
  'VIEW_BRANCH_TRANSACTIONS',
  'VIEW_ALL_TRANSACTIONS',
  'ISSUE_REFUNDS',
  'MANAGE_PAYMENT_LINKS',
  'VIEW_REPORTS',
  'VIEW_SETTLEMENTS',
  'MANAGE_SETTLEMENT_ACCOUNTS',
  'RECONCILE',
  'MANAGE_BRANCHES',
  'MANAGE_TEAM',
  'MANAGE_DEVICES',
  'MANAGE_BUSINESS',
]);
export type Permission = z.infer<typeof PermissionSchema>;

export const RoleSchema = z.enum(['OWNER', 'ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'ACCOUNTANT']);
export type Role = z.infer<typeof RoleSchema>;

export const EmployeeStatusSchema = z.enum(['INVITED', 'ACTIVE', 'SUSPENDED', 'REMOVED']);
export type EmployeeStatus = z.infer<typeof EmployeeStatusSchema>;

export const EmployeeSchema = z.object({
  id: IdSchema,
  firstName: z.string(),
  lastName: z.string(),
  phone: PhoneE164Schema,
  email: z.string().nullable(),
  role: RoleSchema,
  /** Empty for roles with business-wide access (Owner, Administrator, Accountant). */
  branchIds: z.array(IdSchema),
  status: EmployeeStatusSchema,
  permissions: z.array(PermissionSchema),
  deviceIds: z.array(IdSchema),
  invitedAt: IsoDateSchema,
  lastActiveAt: IsoDateSchema.nullable(),
});
export type Employee = z.infer<typeof EmployeeSchema>;

export const MeSchema = z.object({
  employee: EmployeeSchema,
  merchantId: IdSchema.nullable(),
  /** Branch this device is operating at. Cashiers always have one. */
  activeBranchId: IdSchema.nullable(),
  deviceId: IdSchema,
});
export type Me = z.infer<typeof MeSchema>;

export const InviteEmployeeRequestSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  phone: PhoneE164Schema,
  email: z.string().email().nullable(),
  role: RoleSchema.exclude(['OWNER']),
  branchIds: z.array(IdSchema),
});
export type InviteEmployeeRequest = z.infer<typeof InviteEmployeeRequestSchema>;

export const UpdateEmployeeRequestSchema = z
  .object({ role: RoleSchema.exclude(['OWNER']), branchIds: z.array(IdSchema), status: z.enum(['ACTIVE', 'SUSPENDED', 'REMOVED']) })
  .partial();
export type UpdateEmployeeRequest = z.infer<typeof UpdateEmployeeRequestSchema>;

export const ActivityEntrySchema = z.object({
  id: IdSchema,
  employeeId: IdSchema,
  action: z.enum(['SIGNED_IN', 'SIGNED_OUT', 'PAYMENT_REQUESTED', 'REFUND_REQUESTED', 'LINK_CREATED', 'BRANCH_UPDATED', 'TEAM_UPDATED', 'SETTLEMENT_ACCOUNT_CHANGED', 'RECON_NOTE', 'DEVICE_REGISTERED']),
  detail: z.string().nullable(),
  branchId: IdSchema.nullable(),
  deviceName: z.string().nullable(),
  at: IsoDateSchema,
});
export type ActivityEntry = z.infer<typeof ActivityEntrySchema>;

export const DeviceSchema = z.object({
  id: IdSchema,
  name: z.string(),
  model: z.string(),
  platform: z.enum(['android', 'ios', 'web']),
  branchId: IdSchema.nullable(),
  assignedEmployeeId: IdSchema.nullable(),
  /** Set by the backend from the SoftPOS partner's attestation, never by the app alone. */
  softpos: z.enum(['NOT_ELIGIBLE', 'ELIGIBLE', 'PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED']),
  softposReason: z.string().nullable(),
  registeredAt: IsoDateSchema,
  lastSeenAt: IsoDateSchema,
  current: z.boolean(),
});
export type Device = z.infer<typeof DeviceSchema>;
