import { Platform } from 'react-native';

import { IS_MOCK } from '@/api/config';

import { createDemoSdk } from './demo';
import type { SoftPosSdk } from './types';
import { unavailableSdk } from './unavailable';

export type { Eligibility, SoftPosSdk, TapOutcome } from './types';

/**
 * The SoftPOS SDK for this build. To integrate a partner: implement `SoftPosSdk` around their
 * certified SDK (Android only), and return it here for native Android builds in http mode.
 */
function select(): SoftPosSdk {
  if (IS_MOCK) return createDemoSdk();
  if (Platform.OS !== 'android') return { ...unavailableSdk, checkEligibility: async () => ({ eligible: false, reason: 'UNSUPPORTED_PLATFORM' }) };
  return unavailableSdk;
}

export const softPos: SoftPosSdk = select();
