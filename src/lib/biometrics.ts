import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

/** WEB PREVIEW ONLY: browsers have no biometric unlock, so it is reported as unavailable. */
export async function biometricsAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

export async function authenticateBiometric(prompt: string, cancelLabel: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const res = await LocalAuthentication.authenticateAsync({ promptMessage: prompt, cancelLabel, disableDeviceFallback: true });
  return res.success;
}
