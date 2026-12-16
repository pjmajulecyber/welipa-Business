import { create } from 'zustand';

import { secureTokenStore } from '@/api/tokenStore';
import type { OtpChallenge, Tokens } from '@/api/schemas';
import { clearPasscode, getAttempts, hasPasscode, savePasscode, verifyPasscode, type VerifyResult } from '@/lib/passcode';

/**
 * Where the customer is in sign-in. Drives the route guards in app/_layout.tsx.
 *
 * booting       reading secure storage
 * signedOut     no session on this device (welcome, phone, OTP)
 * needsPasscode signed in, Welipa passcode not set on this device yet
 * locked        signed in, app must be unlocked with passcode or biometrics
 * unlocked      normal use
 */
export type SessionStatus = 'booting' | 'signedOut' | 'needsPasscode' | 'locked' | 'unlocked';

export type AuthMode = 'register' | 'login' | 'recovery';

type SessionState = {
  status: SessionStatus;
  signedOutReason: 'expired' | 'loggedOut' | 'recovery' | null;
  lockedUntil: number | null;
  /** In-progress sign-in. Held in memory only, never persisted. */
  flow: { mode: AuthMode; phone: string; challenge: OtpChallenge; issuedAt: number } | null;

  boot: () => Promise<void>;
  startFlow: (mode: AuthMode, phone: string, challenge: OtpChallenge) => void;
  updateChallenge: (challenge: OtpChallenge) => void;
  signedIn: (tokens: Tokens) => Promise<void>;
  setPasscode: (code: string) => Promise<void>;
  finishSetup: () => void;
  unlock: (code: string) => Promise<VerifyResult>;
  unlockWithBiometrics: () => void;
  lock: () => void;
  signOut: (reason: 'expired' | 'loggedOut' | 'recovery') => Promise<void>;
  clearReason: () => void;
};

export const useSession = create<SessionState>()((set, get) => ({
  status: 'booting',
  signedOutReason: null,
  lockedUntil: null,
  flow: null,

  boot: async () => {
    const token = await secureTokenStore.getAccessToken();
    if (!token) return set({ status: 'signedOut' });
    if (!(await hasPasscode())) return set({ status: 'needsPasscode' });
    const att = await getAttempts();
    set({ status: 'locked', lockedUntil: att.lockedUntil && att.lockedUntil > Date.now() ? att.lockedUntil : null });
  },

  startFlow: (mode, phone, challenge) => set({ flow: { mode, phone, challenge, issuedAt: Date.now() } }),
  updateChallenge: (challenge) => {
    const flow = get().flow;
    if (flow) set({ flow: { ...flow, challenge, issuedAt: Date.now() } });
  },

  signedIn: async (tokens) => {
    await secureTokenStore.setTokens(tokens);
    // A new sign-in on this device always sets a fresh Welipa passcode.
    await clearPasscode();
    set({ status: 'needsPasscode', flow: null, signedOutReason: null });
  },

  setPasscode: async (code) => {
    await savePasscode(code);
  },

  finishSetup: () => set({ status: 'unlocked', lockedUntil: null }),

  unlock: async (code) => {
    const res = await verifyPasscode(code);
    if (res.ok) set({ status: 'unlocked', lockedUntil: null });
    else if (res.lockedUntil) set({ lockedUntil: res.lockedUntil });
    return res;
  },

  unlockWithBiometrics: () => set({ status: 'unlocked' }),

  lock: () => {
    if (get().status === 'unlocked') set({ status: 'locked' });
  },

  signOut: async (reason) => {
    await secureTokenStore.clear();
    await clearPasscode();
    set({ status: 'signedOut', signedOutReason: reason, flow: null, lockedUntil: null });
  },

  clearReason: () => set({ signedOutReason: null }),
}));

