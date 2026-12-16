import { deleteSecure, getSecure, SECURE_KEYS, setSecure } from '@/lib/secureStorage';

import type { TokenStore } from './createClient';

/** Tokens live only in the platform keystore via expo-secure-store. */
export const secureTokenStore: TokenStore = {
  getAccessToken: () => getSecure(SECURE_KEYS.accessToken),
  getRefreshToken: () => getSecure(SECURE_KEYS.refreshToken),
  async setTokens(t) {
    await setSecure(SECURE_KEYS.accessToken, t.accessToken);
    await setSecure(SECURE_KEYS.refreshToken, t.refreshToken);
  },
  async clear() {
    await deleteSecure(SECURE_KEYS.accessToken);
    await deleteSecure(SECURE_KEYS.refreshToken);
  },
};
