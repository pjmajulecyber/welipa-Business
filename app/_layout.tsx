import { Figtree_400Regular } from '@expo-google-fonts/figtree/400Regular';
import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium';
import { Figtree_600SemiBold } from '@expo-google-fonts/figtree/600SemiBold';
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ApiProvider } from '@/api/ApiProvider';
import { buildApiClient } from '@/api';
import { DEV_TOOLS_ENABLED } from '@/dev/flags';
import { useSession } from '@/features/auth/session';
import '@/i18n';
import { setupOnlineManager } from '@/lib/network';
import { createQueryClient } from '@/queryClient';
import { ThemeProvider, useTheme } from '@/theme';

void SplashScreen.preventAutoHideAsync();
setupOnlineManager();

const queryClient = createQueryClient();
const api = buildApiClient({ onSessionExpired: () => void useSession.getState().signOut('expired') });

/** Lock after a minute in the background: shared counter phones change hands. */
const BACKGROUND_LOCK_MS = 60_000;

function useBackgroundLock() {
  const lock = useSession((s) => s.lock);
  const since = useRef<number | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') since.current = Date.now();
      if (state === 'active' && since.current && Date.now() - since.current > BACKGROUND_LOCK_MS) lock();
      if (state === 'active') since.current = null;
    });
    return () => sub.remove();
  }, [lock]);
}

function RootNavigator() {
  const theme = useTheme();
  const status = useSession((s) => s.status);
  useBackgroundLock();

  useEffect(() => {
    if (status === 'signedOut') queryClient.clear();
  }, [status]);

  const previous = useRef<typeof status | null>(null);
  useEffect(() => {
    if (previous.current === status) return;
    previous.current = status;
    const target = { signedOut: '/welcome', needsPasscode: '/passcode-setup', locked: '/unlock', unlocked: '/', booting: null }[status];
    if (target) router.replace(target as '/');
  }, [status]);

  return (
    <>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.background }, animation: 'slide_from_right' }}>
        <Stack.Protected guard={status === 'signedOut'}>
          <Stack.Screen name="(onboarding)/welcome" options={{ animation: 'fade' }} />
          <Stack.Screen name="(auth)/phone" />
          <Stack.Screen name="(auth)/otp" />
          <Stack.Screen name="(auth)/session-expired" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'needsPasscode'}>
          <Stack.Screen name="(auth)/passcode-setup" options={{ gestureEnabled: false }} />
          <Stack.Screen name="(auth)/biometrics" options={{ gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={status === 'locked'}>
          <Stack.Screen name="(auth)/unlock" options={{ gestureEnabled: false, animation: 'fade' }} />
          <Stack.Screen name="(auth)/locked" options={{ gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={status === 'unlocked'}>
          <Stack.Screen name="(app)" options={{ animation: 'fade' }} />
        </Stack.Protected>
        <Stack.Protected guard={DEV_TOOLS_ENABLED}>
          <Stack.Screen name="dev" options={{ presentation: 'modal' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold });
  const status = useSession((s) => s.status);
  const boot = useSession((s) => s.boot);

  useEffect(() => {
    void boot();
  }, [boot]);

  const ready = fontsLoaded && status !== 'booting';
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <ApiProvider client={api}>
          <ThemeProvider>
            <RootNavigator />
          </ThemeProvider>
        </ApiProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
