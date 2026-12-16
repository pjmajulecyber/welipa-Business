import * as Crypto from 'expo-crypto';

/** RFC 4122 v4 UUID, used for idempotency keys and device ids. */
export function uuid(): string {
  return Crypto.randomUUID();
}
