import AsyncStorage from '@react-native-async-storage/async-storage';

import type {
  ActivityEntry,
  AppNotification,
  Branch,
  Device,
  Employee,
  Kyb,
  Merchant,
  NotificationSettings,
  Payment,
  PaymentLink,
  ReconException,
  Settlement,
  SettlementAccount,
  TimelineEntry,
} from '../schemas';
import { DEFAULT_SCENARIO, type Scenario } from './scenarios';
import { buildSeed } from './seed';

/**
 * State of the simulated backend, persisted between launches. Fake server data only:
 * never tokens, never card data, never full phone numbers in payments.
 */

/** A scheduled change to a payment, applied once its time has passed. */
export type Step = {
  atMs: number;
  status?: Payment['status'];
  source: TimelineEntry['source'];
  note: string | null;
  verify?: NonNullable<Payment['verification']['source']>;
  fail?: { code: string; reason: string };
  customer?: Partial<Payment['customer']>;
};

export type MockPayment = Payment & {
  script: Step[];
  /** Created during this session (seeded history doesn't send notifications). */
  live: boolean;
  /** Mock-only: when each processing refund completes. */
  refundDue: Record<string, number>;
};

export type MockDb = {
  version: 1;
  scenario: Scenario;
  seededAt: number;
  merchant: Merchant | null;
  kyb: Kyb;
  branches: Branch[];
  employees: Employee[];
  devices: Device[];
  activity: ActivityEntry[];
  sessions: Record<string, { employeeId: string; deviceId: string; activeBranchId: string | null }>;
  payments: MockPayment[];
  idempotency: Record<string, { id: string; fingerprint: string }>;
  links: PaymentLink[];
  settlements: Settlement[];
  settlementAccounts: SettlementAccount[];
  exceptions: ReconException[];
  notifications: AppNotification[];
  notificationSettings: NotificationSettings;
  challenges: Record<string, { phone: string; purpose: 'register' | 'login' | 'recovery'; expiresAt: string; deviceId?: string }>;
  counter: number;
};

const STORAGE_KEY = 'welipa-business.mockdb.v1';

let db: MockDb | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export async function loadDb(): Promise<MockDb> {
  if (db) return db;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockDb;
      if (parsed.version === 1) {
        db = parsed;
        return db;
      }
    }
  } catch {
    // fall through to a fresh seed
  }
  db = buildSeed('seeded', Date.now(), DEFAULT_SCENARIO);
  scheduleSave();
  return db;
}

export function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (db) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  }, 50);
}

export async function flushDb() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (db) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

/** Replaces the mock state. Keeps signed-in sessions whose employee still exists. */
export async function resetDb(kind: 'seeded' | 'empty', keepSessions = true): Promise<MockDb> {
  const prev = db ?? (await loadDb());
  const next = buildSeed(kind, Date.now(), prev.scenario);
  if (keepSessions) {
    for (const [sid, s] of Object.entries(prev.sessions)) {
      if (next.employees.some((e) => e.id === s.employeeId)) next.sessions[sid] = s;
    }
  }
  db = next;
  await flushDb();
  return db;
}

export function setDb(next: MockDb) {
  db = next;
  scheduleSave();
}

/** For tests: start from a known state without touching storage. */
export function setDbForTests(next: MockDb | null) {
  db = next;
}
