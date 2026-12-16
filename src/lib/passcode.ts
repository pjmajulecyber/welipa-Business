import * as Crypto from 'expo-crypto';

import { deleteSecure, getSecure, SECURE_KEYS, setSecure } from './secureStorage';

/**
 * The Welipa passcode unlocks this app on this device. It is checked locally, stored only as a
 * salted SHA-256 hash in secure storage, and never sent anywhere. It is NOT a mobile money or
 * bank PIN, and the app tells customers not to reuse one.
 */

export const PASSCODE_LENGTH = 6;
export const MAX_ATTEMPTS = 5;
export const LOCKOUT_MS = 5 * 60_000;

async function hash(code: string, salt: string) {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${code}`);
}

/** Rejects codes that are trivially guessable. */
export function isWeakPasscode(code: string): boolean {
  if (/^(\d)\1+$/.test(code)) return true;
  const asc = '01234567890123456789';
  const desc = '98765432109876543210';
  return asc.includes(code) || desc.includes(code);
}

export async function savePasscode(code: string) {
  const salt = Crypto.randomUUID();
  await setSecure(SECURE_KEYS.passcodeHash, `${salt}:${await hash(code, salt)}`);
  await deleteSecure(SECURE_KEYS.passcodeAttempts);
}

export async function hasPasscode(): Promise<boolean> {
  return (await getSecure(SECURE_KEYS.passcodeHash)) !== null;
}

export async function clearPasscode() {
  await deleteSecure(SECURE_KEYS.passcodeHash);
  await deleteSecure(SECURE_KEYS.passcodeAttempts);
}

type Attempts = { count: number; lockedUntil: number | null };

export async function getAttempts(): Promise<Attempts> {
  const raw = await getSecure(SECURE_KEYS.passcodeAttempts);
  if (!raw) return { count: 0, lockedUntil: null };
  try {
    return JSON.parse(raw) as Attempts;
  } catch {
    return { count: 0, lockedUntil: null };
  }
}

export type VerifyResult = { ok: true } | { ok: false; remaining: number; lockedUntil: number | null };

export async function verifyPasscode(code: string, now = Date.now()): Promise<VerifyResult> {
  const att = await getAttempts();
  if (att.lockedUntil && att.lockedUntil > now) return { ok: false, remaining: 0, lockedUntil: att.lockedUntil };
  const stored = await getSecure(SECURE_KEYS.passcodeHash);
  const [salt, expected] = (stored ?? ':').split(':');
  if (stored && salt && expected === (await hash(code, salt))) {
    await deleteSecure(SECURE_KEYS.passcodeAttempts);
    return { ok: true };
  }
  const count = (att.lockedUntil && att.lockedUntil <= now ? 0 : att.count) + 1;
  const lockedUntil = count >= MAX_ATTEMPTS ? now + LOCKOUT_MS : null;
  await setSecure(SECURE_KEYS.passcodeAttempts, JSON.stringify({ count: lockedUntil ? 0 : count, lockedUntil }));
  return { ok: false, remaining: Math.max(0, MAX_ATTEMPTS - count), lockedUntil };
}
