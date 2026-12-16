import { z } from 'zod';

import { logger } from '@/lib/logger';

import type { ApiClient } from './client';
import { ApiError, toApiErrorCode } from './errors';
import {
  ActivityEntrySchema,
  ApiErrorBodySchema,
  AuthResultSchema,
  BranchSchema,
  CapabilitiesSchema,
  DashboardSchema,
  DeviceSchema,
  EmployeeSchema,
  KybSchema,
  MeSchema,
  MerchantSchema,
  NotificationSchema,
  NotificationSettingsSchema,
  OtpChallengeSchema,
  paginated,
  PaymentLinkSchema,
  PaymentSchema,
  ReconExceptionSchema,
  ReconSummarySchema,
  RefundSchema,
  ReportSchema,
  SettlementAccountSchema,
  SettlementSchema,
  SettlementSummarySchema,
  StaticQrSchema,
  TokensSchema,
} from './schemas';
import type { Transport, TransportRequest } from './transport';

export type TokenStore = {
  getAccessToken(): Promise<string | null>;
  getRefreshToken(): Promise<string | null>;
  setTokens(tokens: z.infer<typeof TokensSchema>): Promise<void>;
  clear(): Promise<void>;
};

export type ClientOptions = {
  transport: Transport;
  tokens: TokenStore;
  onSessionExpired?: () => void;
};

const Empty = z.unknown();
const PUBLIC_PATHS = ['/auth/register', '/auth/verify-phone', '/auth/login', '/auth/refresh', '/auth/recovery'];

/**
 * The single ApiClient implementation: auth header, one refresh on SESSION_EXPIRED, error
 * mapping and Zod validation of every response. Mock and HTTP differ only in the transport.
 */
export function createApiClient({ transport, tokens, onSessionExpired }: ClientOptions): ApiClient {
  let refreshing: Promise<boolean> | null = null;

  async function tryRefresh(): Promise<boolean> {
    if (!refreshing) {
      refreshing = (async () => {
        const rt = await tokens.getRefreshToken();
        if (!rt) return false;
        try {
          const res = await transport({ method: 'POST', path: '/auth/refresh', body: { refreshToken: rt } });
          if (res.status >= 400) return false;
          await tokens.setTokens(TokensSchema.parse(res.body));
          return true;
        } catch {
          return false;
        }
      })().finally(() => {
        setTimeout(() => (refreshing = null), 0);
      });
    }
    return refreshing;
  }

  async function send<T extends z.ZodType>(schema: T, req: TransportRequest, retried = false): Promise<z.infer<T>> {
    const headers: Record<string, string> = { ...(req.headers ?? {}) };
    if (!PUBLIC_PATHS.includes(req.path)) {
      const at = await tokens.getAccessToken();
      if (at) headers.Authorization = `Bearer ${at}`;
    }
    const res = await transport({ ...req, headers });

    if (res.status >= 400) {
      const parsed = ApiErrorBodySchema.safeParse(res.body);
      const code = parsed.success ? toApiErrorCode(parsed.data.error.code) : res.status === 401 ? 'UNAUTHORIZED' : res.status === 403 ? 'FORBIDDEN' : 'SERVER_ERROR';
      const err = new ApiError(code, res.status, parsed.success ? parsed.data.error.message : undefined, parsed.success ? (parsed.data.error.details ?? {}) : {});
      if ((code === 'SESSION_EXPIRED' || code === 'UNAUTHORIZED') && !PUBLIC_PATHS.includes(req.path)) {
        if (!retried && (await tryRefresh())) return send(schema, req, true);
        await tokens.clear();
        onSessionExpired?.();
        throw new ApiError('SESSION_EXPIRED', res.status);
      }
      throw err;
    }

    const parsed = schema.safeParse(res.body);
    if (!parsed.success) {
      logger.error(`Response failed validation: ${req.method} ${req.path.replace(/\/[\w-]{8,}/g, '/:id')}`, parsed.error.issues.map((i) => i.path.join('.')));
      throw new ApiError('SERVER_ERROR', res.status, 'Invalid response from server');
    }
    return parsed.data;
  }

  const enc = encodeURIComponent;
  const idem = (key: string) => ({ 'Idempotency-Key': key });

  return {
    register: (body) => send(OtpChallengeSchema, { method: 'POST', path: '/auth/register', body }),
    verifyPhone: (body) => send(AuthResultSchema, { method: 'POST', path: '/auth/verify-phone', body }),
    login: (body) => send(OtpChallengeSchema, { method: 'POST', path: '/auth/login', body }),
    refresh: (refreshToken) => send(TokensSchema, { method: 'POST', path: '/auth/refresh', body: { refreshToken } }),
    logout: async () => {
      await send(Empty, { method: 'POST', path: '/auth/logout' });
    },
    startRecovery: (body) => send(OtpChallengeSchema, { method: 'POST', path: '/auth/recovery', body }),

    getMe: () => send(MeSchema, { method: 'GET', path: '/me' }),
    setActiveBranch: (branchId) => send(MeSchema, { method: 'PUT', path: '/me/active-branch', body: { branchId } }),
    getMerchant: () => send(MerchantSchema, { method: 'GET', path: '/merchant' }),
    createMerchant: (body) => send(MerchantSchema, { method: 'POST', path: '/merchant', body }),
    updateMerchant: (body) => send(MerchantSchema, { method: 'PATCH', path: '/merchant', body }),
    getKyb: () => send(KybSchema, { method: 'GET', path: '/merchant/kyb' }),
    uploadKybDocument: (body) => send(KybSchema, { method: 'POST', path: '/merchant/kyb/documents', body }),
    submitKyb: () => send(KybSchema, { method: 'POST', path: '/merchant/kyb/submit' }),
    answerKybRequest: (id, answer) => send(KybSchema, { method: 'POST', path: `/merchant/kyb/requests/${enc(id)}`, body: { answer } }),

    getCapabilities: (branchId) => send(CapabilitiesSchema, { method: 'GET', path: '/capabilities', query: { branchId: branchId ?? undefined } }),

    createPayment: (body, key) => send(PaymentSchema, { method: 'POST', path: '/payments', body, headers: idem(key) }),
    getPayment: (id) => send(PaymentSchema, { method: 'GET', path: `/payments/${enc(id)}` }),
    listPayments: (filter) => send(paginated(PaymentSchema), { method: 'GET', path: '/payments', query: filter }),
    requeryPayment: (id) => send(PaymentSchema, { method: 'POST', path: `/payments/${enc(id)}/requery` }),
    cancelPayment: (id) => send(PaymentSchema, { method: 'POST', path: `/payments/${enc(id)}/cancel` }),
    submitSoftPosResult: (id, body) => send(PaymentSchema, { method: 'POST', path: `/payments/${enc(id)}/softpos-result`, body }),
    refundPayment: (id, body, key) => send(RefundSchema, { method: 'POST', path: `/payments/${enc(id)}/refunds`, body, headers: idem(key) }),

    getStaticQr: (branchId) => send(StaticQrSchema, { method: 'GET', path: `/branches/${enc(branchId)}/qr` }),
    listPaymentLinks: (status) => send(z.array(PaymentLinkSchema), { method: 'GET', path: '/payment-links', query: { status } }),
    getPaymentLink: (id) => send(PaymentLinkSchema, { method: 'GET', path: `/payment-links/${enc(id)}` }),
    createPaymentLink: (body, key) => send(PaymentLinkSchema, { method: 'POST', path: '/payment-links', body, headers: idem(key) }),
    cancelPaymentLink: (id) => send(PaymentLinkSchema, { method: 'POST', path: `/payment-links/${enc(id)}/cancel` }),

    listBranches: () => send(z.array(BranchSchema), { method: 'GET', path: '/branches' }),
    getBranch: (id) => send(BranchSchema, { method: 'GET', path: `/branches/${enc(id)}` }),
    createBranch: (body) => send(BranchSchema, { method: 'POST', path: '/branches', body }),
    updateBranch: (id, body) => send(BranchSchema, { method: 'PUT', path: `/branches/${enc(id)}`, body }),
    listEmployees: () => send(z.array(EmployeeSchema), { method: 'GET', path: '/employees' }),
    getEmployee: (id) => send(EmployeeSchema, { method: 'GET', path: `/employees/${enc(id)}` }),
    inviteEmployee: (body) => send(EmployeeSchema, { method: 'POST', path: '/employees', body }),
    updateEmployee: (id, body) => send(EmployeeSchema, { method: 'PATCH', path: `/employees/${enc(id)}`, body }),
    listActivity: (filter) => send(z.array(ActivityEntrySchema), { method: 'GET', path: '/activity', query: filter }),
    listDevices: () => send(z.array(DeviceSchema), { method: 'GET', path: '/devices' }),
    updateDevice: (id, body) => send(DeviceSchema, { method: 'PATCH', path: `/devices/${enc(id)}`, body }),
    activateSoftPos: (id, attestation) => send(DeviceSchema, { method: 'POST', path: `/devices/${enc(id)}/softpos`, body: { attestation } }),

    getDashboard: (branchId) => send(DashboardSchema, { method: 'GET', path: '/dashboard', query: { branchId: branchId ?? undefined } }),
    getReport: (q) => send(ReportSchema, { method: 'GET', path: '/reports/sales', query: q }),
    getSettlementSummary: () => send(SettlementSummarySchema, { method: 'GET', path: '/settlements/summary' }),
    listSettlements: (cursor) => send(paginated(SettlementSchema), { method: 'GET', path: '/settlements', query: { cursor } }),
    getSettlement: (id) => send(SettlementSchema, { method: 'GET', path: `/settlements/${enc(id)}` }),
    listSettlementAccounts: () => send(z.array(SettlementAccountSchema), { method: 'GET', path: '/settlement-accounts' }),
    addSettlementAccount: (body) => send(SettlementAccountSchema, { method: 'POST', path: '/settlement-accounts', body }),
    setPrimarySettlementAccount: (id) => send(SettlementAccountSchema, { method: 'POST', path: `/settlement-accounts/${enc(id)}/primary` }),

    getReconSummary: () => send(ReconSummarySchema, { method: 'GET', path: '/reconciliation/summary' }),
    listReconExceptions: (filter) => send(z.array(ReconExceptionSchema), { method: 'GET', path: '/reconciliation/exceptions', query: filter }),
    getReconException: (id) => send(ReconExceptionSchema, { method: 'GET', path: `/reconciliation/exceptions/${enc(id)}` }),
    actOnReconException: (id, body) => send(ReconExceptionSchema, { method: 'POST', path: `/reconciliation/exceptions/${enc(id)}/actions`, body }),

    listNotifications: () => send(z.array(NotificationSchema), { method: 'GET', path: '/notifications' }),
    markNotificationRead: async (id) => {
      await send(Empty, { method: 'POST', path: `/notifications/${enc(id)}/read` });
    },
    markAllNotificationsRead: async () => {
      await send(Empty, { method: 'POST', path: '/notifications/read-all' });
    },
    getNotificationSettings: () => send(NotificationSettingsSchema, { method: 'GET', path: '/me/notification-settings' }),
    updateNotificationSettings: (body) => send(NotificationSettingsSchema, { method: 'PATCH', path: '/me/notification-settings', body }),
  };
}
