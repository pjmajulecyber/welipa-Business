/**
 * @jest-environment node
 */
/**
 * Contract check against the real backend (backend/). Runs only when WELIPA_BACKEND_URL is set:
 *
 *   WELIPA_BACKEND_URL=http://127.0.0.1:8000 npx jest backendContract
 *
 * It drives the backend through the app's own ApiClient and HTTP transport, so every response is
 * validated by the same Zod schemas the screens rely on. The backend must run with development
 * settings (simulated providers, OTP 123456, DEV_AUTO_APPROVE_KYB_SECONDS=1). No real money moves.
 */
import { createApiClient, type TokenStore } from '@/api/createClient';
import { isApiError } from '@/api/errors';
import { createHttpTransport } from '@/api/http/transport';

const BASE = process.env.WELIPA_BACKEND_URL;

/** The React Native preset stubs fetch, so this test gets a minimal real one on Node's http module. */
function nodeFetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Response> {
  const http = jest.requireActual('http') as typeof import('http');
  return new Promise((resolve, reject) => {
    const headers = { ...(init.headers ?? {}), ...(init.body ? { 'Content-Length': String(Buffer.byteLength(init.body)) } : {}) };
    const req = http.request(url, { method: init.method ?? 'GET', headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text: async () => text } as unknown as Response));
    });
    req.on('error', reject);
    if (init.body) req.write(init.body);
    req.end();
  });
}
if (BASE) globalThis.fetch = nodeFetch as unknown as typeof fetch;
const run = BASE ? describe : describe.skip;
jest.setTimeout(120_000);

function memoryTokens(): TokenStore {
  let t: { accessToken: string; refreshToken: string } | null = null;
  return {
    getAccessToken: async () => t?.accessToken ?? null,
    getRefreshToken: async () => t?.refreshToken ?? null,
    setTokens: async (x) => {
      t = x;
    },
    clear: async () => {
      t = null;
    },
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const phone = (n: number) => `+2547${String(Date.now()).slice(-6)}${String(n).padStart(2, '0')}`;
const key = () => `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

async function signedIn(p: string, mode: 'register' | 'login') {
  const tokens = memoryTokens();
  const api = createApiClient({ transport: createHttpTransport(BASE!), tokens });
  const ch = mode === 'register' ? await api.register({ phone: p, language: 'en' }) : await api.login({ phone: p, deviceId: `dev-${p.slice(-4)}` });
  const auth = await api.verifyPhone({ challengeId: ch.challengeId, code: '123456' });
  await tokens.setTokens(auth.tokens);
  return { api, tokens, auth };
}

async function until<T>(fn: () => Promise<T>, ok: (v: T) => boolean, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  let v = await fn();
  while (!ok(v) && Date.now() < end) {
    await sleep(1000);
    v = await fn();
  }
  return v;
}

run('backend contract (real HTTP, app schemas)', () => {
  it('runs a merchant day end to end and every response matches the app schemas', async () => {
    const ownerPhone = phone(1);
    const { api, auth } = await signedIn(ownerPhone, 'register');
    expect(auth.isNewUser).toBe(true);
    expect((await api.getMe()).merchantId).toBeNull();

    const m = await api.createMerchant({
      legalName: 'Contract Test Traders Ltd', tradingName: 'Contract Test', category: 'RETAIL', country: 'KE',
      city: 'Nairobi', address: 'Moi Avenue 1', ownerFirstName: 'Achieng', ownerLastName: 'Otieno',
    });
    expect(m.kybStatus).toBe('UNVERIFIED');
    let kyb = await api.getKyb();
    for (const d of kyb.documents) kyb = await api.uploadKybDocument({ type: d.type, uri: 'file:///doc.pdf', fileName: 'doc.pdf' });
    kyb = await api.submitKyb();
    expect(kyb.status).toBe('UNDER_REVIEW');
    await sleep(1500);
    await api.getKyb(); // development auto-approval
    expect((await api.getMerchant()).kybStatus).toBe('VERIFIED');
    await api.updateMerchant({ contactEmail: 'owner@example.com' });

    const me = await api.getMe();
    const branches = await api.listBranches();
    const branchId = branches[0]!.id;
    await api.getBranch(branchId);
    const westlands = await api.createBranch({ name: 'Westlands', address: 'Waiyaki Way', city: 'Nairobi', phone: null, managerId: null, enabledMethods: ['MOBILE_MONEY'], status: 'ACTIVE' });
    await api.updateBranch(westlands.id, { name: 'Westlands Mall', address: 'Waiyaki Way', city: 'Nairobi', phone: null, managerId: null, enabledMethods: ['MOBILE_MONEY'], status: 'ACTIVE' });
    await api.setActiveBranch(branchId);

    const caps = await api.getCapabilities(branchId);
    expect(caps.methods.find((x) => x.method === 'MOBILE_MONEY')?.available).toBe(true);
    await api.getStaticQr(branchId).catch((e) => expect(isApiError(e)).toBe(true));

    // Mobile money: an accepted request is not a payment.
    const p = await api.createPayment(
      { method: 'MOBILE_MONEY', providerId: 'mpesa-ke', customerPhone: '+254711000100', amount: '1500.00', currency: 'KES', branchId, description: 'Groceries' },
      key(),
    );
    expect(p.verification.verified).toBe(false);
    const done = await until(() => api.getPayment(p.id), (x) => x.status === 'SUCCESSFUL');
    expect(done.status).toBe('SUCCESSFUL');
    expect(done.verification.verified).toBe(true);
    await api.requeryPayment(p.id);
    await api.listPayments({});

    // Cancelled by the (simulated) customer.
    const c = await api.createPayment(
      { method: 'MOBILE_MONEY', providerId: 'mpesa-ke', customerPhone: '+254711000001', amount: '200.00', currency: 'KES', branchId, description: null },
      key(),
    );
    expect((await until(() => api.getPayment(c.id), (x) => x.status === 'FAILED')).status).toBe('FAILED');

    // Tap to Pay (sandbox SoftPOS; the app never sees card data).
    await api.activateSoftPos(me.deviceId!, 'demo-attestation.eligible');
    const card = await api.createPayment({ method: 'CARD_SOFTPOS', amount: '2500.00', currency: 'KES', branchId, description: null }, key());
    expect(card.status).toBe('INITIATED');
    const approved = await api.submitSoftPosResult(card.id, { sdkResultToken: `demo-sdk.VISA.4242.${key()}` });
    expect(approved.status).toBe('SUCCESSFUL');
    const toCancel = await api.createPayment({ method: 'CARD_SOFTPOS', amount: '100.00', currency: 'KES', branchId, description: null }, key());
    expect((await api.cancelPayment(toCancel.id)).status).toBe('CANCELLED');

    // Refund and links.
    const refund = await api.refundPayment(p.id, { amount: '500.00', reason: 'Returned item' }, key());
    expect(['PROCESSING', 'REQUESTED']).toContain(refund.status);
    expect((await until(() => api.getPayment(p.id), (x) => x.status === 'PARTIALLY_REFUNDED')).status).toBe('PARTIALLY_REFUNDED');
    const link = await api.createPaymentLink(
      { amount: '750.00', currency: 'KES', description: 'Invoice 42', branchId, customerName: null, customerPhone: null, expiresInHours: 24 },
      key(),
    );
    await api.getPaymentLink(link.id);
    await api.listPaymentLinks();
    expect((await api.cancelPaymentLink(link.id)).status).toBe('CANCELLED');

    // Team.
    const cashierPhone = phone(2);
    const emp = await api.inviteEmployee({ firstName: 'Brian', lastName: 'Kip', phone: cashierPhone, email: null, role: 'CASHIER', branchIds: [branchId] });
    await api.getEmployee(emp.id);
    await api.listEmployees();
    await api.listActivity({});
    await api.listDevices();
    const cashier = await signedIn(cashierPhone, 'login');
    const cashierDash = await cashier.api.getDashboard(null);
    expect(cashierDash.lastSettlement).toBeNull();
    await expect(cashier.api.listSettlements()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await api.updateEmployee(emp.id, { status: 'SUSPENDED' });

    // Money views.
    await api.getDashboard(null);
    const today = new Date().toISOString().slice(0, 10);
    await api.getReport({ from: today, to: today });
    await api.getSettlementSummary();
    await api.listSettlements();
    const acct = await api.addSettlementAccount({ kind: 'BANK', institution: 'KCB', accountName: 'Contract Test', accountNumber: '1234 5678 90' });
    expect(acct.accountMasked).not.toContain('1234 5678');
    await api.listSettlementAccounts();
    await api.getReconSummary();
    const exceptions = await api.listReconExceptions({});
    if (exceptions[0]) await api.getReconException(exceptions[0].id);

    // Notifications and session.
    await api.listNotifications();
    await api.markAllNotificationsRead();
    await api.getNotificationSettings();
    await api.updateNotificationSettings({ paymentSuccess: true });
    await api.logout();
    await expect(api.getMe()).rejects.toBeTruthy();
  });
});
