import { createApiClient, type TokenStore } from '@/api/createClient';
import { setDbForTests } from '@/api/mock/db';
import { DEFAULT_SCENARIO, type Scenario } from '@/api/mock/scenarios';
import { buildSeed, DEMO_OWNER_PHONE } from '@/api/mock/seed';
import { createMockTransport } from '@/api/mock/transport';
import type { Tokens } from '@/api/schemas';

export function memoryTokens(): TokenStore & { current: Tokens | null } {
  const store = {
    current: null as Tokens | null,
    getAccessToken: async () => store.current?.accessToken ?? null,
    getRefreshToken: async () => store.current?.refreshToken ?? null,
    setTokens: async (t: Tokens) => {
      store.current = t;
    },
    clear: async () => {
      store.current = null;
    },
  };
  return store;
}

/** A mock-backed ApiClient with zero latency and a controllable clock. */
export async function makeTestClient(opts: { kind?: 'seeded' | 'empty'; scenario?: Scenario; now?: () => number; phone?: string } = {}) {
  const now = opts.now ?? Date.now;
  const db = buildSeed(opts.kind ?? 'seeded', now(), opts.scenario ?? DEFAULT_SCENARIO);
  setDbForTests(db);
  const tokens = memoryTokens();
  const api = createApiClient({ transport: createMockTransport({ latency: [0, 0], now }), tokens });
  const ch = await api.login({ phone: opts.phone ?? DEMO_OWNER_PHONE, deviceId: 'test' });
  const res = await api.verifyPhone({ challengeId: ch.challengeId, code: '123456' });
  await tokens.setTokens(res.tokens);
  return { api, db, tokens };
}

/** A clock tests can move forward. */
export function testClock(start = Date.parse('2026-12-16T09:30:00Z')) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}
