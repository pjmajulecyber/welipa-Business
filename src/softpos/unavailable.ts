import type { SoftPosSdk } from './types';

/** Used in production until a certified SDK is integrated: Tap to Pay is honestly unavailable. */
export const unavailableSdk: SoftPosSdk = {
  name: 'Not integrated',
  simulated: false,
  checkEligibility: async () => ({ eligible: false, reason: 'NOT_INTEGRATED' }),
  attest: async () => {
    throw new Error('SoftPOS SDK not integrated');
  },
  startTap: async () => ({ kind: 'error', message: 'SoftPOS SDK not integrated' }),
};
