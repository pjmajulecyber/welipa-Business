import { flushDb, loadDb, resetDb } from './db';
import { nextId } from './engine';
import type { Scenario } from './scenarios';
import { _internal } from './transport';

/** Dev tools only (scenario switcher, reset, act-as). Not part of ApiClient. */
export const mockControl = {
  async getScenario(): Promise<Scenario> {
    return (await loadDb()).scenario;
  },
  async setScenario(s: Scenario) {
    const db = await loadDb();
    db.scenario = s;
    if (db.merchant) {
      if (s === 'kyb_restricted') {
        db.merchant.kybStatus = 'RESTRICTED';
        db.merchant.kybNote = 'Card acceptance and payment links are paused while we review an updated business permit.';
      } else if (db.merchant.kybStatus === 'RESTRICTED') {
        db.merchant.kybStatus = 'VERIFIED';
        db.merchant.kybNote = null;
      }
      db.kyb.status = db.merchant.kybStatus;
    }
    await flushDb();
  },
  async reset(kind: 'seeded' | 'empty') {
    await resetDb(kind);
  },
  async listEmployees() {
    const db = await loadDb();
    return db.employees.filter((e) => e.status === 'ACTIVE').map((e) => ({ id: e.id, name: `${e.firstName} ${e.lastName}`.trim() || e.phone, role: e.role }));
  },
  async currentEmployeeId(): Promise<string | null> {
    const db = await loadDb();
    return Object.values(db.sessions)[0]?.employeeId ?? null;
  },
  /** Every signed-in session on this install acts as this employee. Demonstrates role-based access. */
  async actAs(employeeId: string) {
    const db = await loadDb();
    for (const s of Object.values(db.sessions)) {
      s.employeeId = employeeId;
      s.activeBranchId = null;
    }
    await flushDb();
  },
  /** Simulates a customer opening a payment link and paying it with M-Pesa. */
  async payLink(linkId: string) {
    const db = await loadDb();
    const link = db.links.find((l) => l.id === linkId);
    if (!link || link.status !== 'ACTIVE') return false;
    const now = Date.now();
    const { newPayment, mobileMoneyScript } = _internal();
    const owner = db.employees.find((e) => e.id === link.createdBy) ?? db.employees[0];
    if (!owner) return false;
    const p = newPayment(db, { sid: 'link', employee: owner, deviceId: 'checkout', activeBranchId: link.branchId }, 'PAYMENT_LINK', link.amount, link.currency, link.branchId, link.description, now);
    p.deviceId = null;
    p.linkId = link.id;
    p.provider = { id: 'mpesa-ke', name: 'M-Pesa' };
    p.customer.phoneMasked = '+254 7•• ••• 214';
    p.timeline[0] = { status: 'INITIATED', at: new Date(now).toISOString(), source: 'PROVIDER', note: 'Customer opened the payment link' };
    p.script = mobileMoneyScript('success', now, 'M-Pesa');
    link.paymentIds.push(p.id);
    db.payments.unshift(p);
    nextId(db, 'x');
    await flushDb();
    return true;
  },
};

export { SCENARIOS, type Scenario } from './scenarios';
