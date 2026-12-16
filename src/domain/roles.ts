import type { Permission, Role } from '@/api/schemas';

/**
 * Role templates. The backend owns the real mapping and returns each employee's effective
 * permissions; this copy is used to explain roles in the Team screens and by the mock backend.
 */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  OWNER: [
    'ACCEPT_PAYMENTS',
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
  ],
  ADMIN: ['ACCEPT_PAYMENTS', 'VIEW_ALL_TRANSACTIONS', 'ISSUE_REFUNDS', 'MANAGE_PAYMENT_LINKS', 'VIEW_REPORTS', 'VIEW_SETTLEMENTS', 'RECONCILE', 'MANAGE_BRANCHES', 'MANAGE_TEAM', 'MANAGE_DEVICES'],
  BRANCH_MANAGER: ['ACCEPT_PAYMENTS', 'VIEW_BRANCH_TRANSACTIONS', 'ISSUE_REFUNDS', 'MANAGE_PAYMENT_LINKS', 'VIEW_REPORTS', 'MANAGE_DEVICES'],
  CASHIER: ['ACCEPT_PAYMENTS', 'VIEW_OWN_TRANSACTIONS'],
  ACCOUNTANT: ['VIEW_ALL_TRANSACTIONS', 'VIEW_REPORTS', 'VIEW_SETTLEMENTS', 'RECONCILE'],
};

export const ROLES: Role[] = ['OWNER', 'ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'ACCOUNTANT'];

/** Roles that work across the whole business rather than assigned branches. */
export const BUSINESS_WIDE_ROLES: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT'];

export function can(permissions: readonly Permission[] | undefined, p: Permission): boolean {
  return !!permissions && permissions.includes(p);
}

export function canSeeTransactions(permissions: readonly Permission[] | undefined): boolean {
  return can(permissions, 'VIEW_ALL_TRANSACTIONS') || can(permissions, 'VIEW_BRANCH_TRANSACTIONS') || can(permissions, 'VIEW_OWN_TRANSACTIONS');
}
