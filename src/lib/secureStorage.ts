import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Tokens and other secrets go here and nowhere else. Never AsyncStorage.
 *
 * WEB PREVIEW ONLY: browsers have no secure keystore, so on web values live in
 * sessionStorage (cleared when the tab closes). The web build is a demo; it is not a
 * supported way to use Welipa with real accounts.
 */

const isWeb = Platform.OS === 'web';

function webStore(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export const SECURE_KEYS = {
  accessToken: 'welipa.accessToken',
  refreshToken: 'welipa.refreshToken',
  passcodeHash: 'welipa.passcodeHash',
  passcodeAttempts: 'welipa.passcodeAttempts',
  deviceId: 'welipa.deviceId',
  pendingTransfer: 'welipa.pendingTransfer',
} as const;

export type SecureKey = (typeof SECURE_KEYS)[keyof typeof SECURE_KEYS];

export async function getSecure(key: SecureKey): Promise<string | null> {
  if (isWeb) return webStore()?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

export async function setSecure(key: SecureKey, value: string): Promise<void> {
  if (isWeb) {
    webStore()?.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export async function deleteSecure(key: SecureKey): Promise<void> {
  if (isWeb) {
    webStore()?.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
