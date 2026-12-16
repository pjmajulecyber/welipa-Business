import { Stack } from 'expo-router';

import { useTheme } from '@/theme';

export default function AppLayout() {
  const { colors } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'none' }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="setup" options={{ gestureEnabled: false }} />
      <Stack.Screen name="accept/index" />
      <Stack.Screen name="payment/[id]" options={{ gestureEnabled: false }} />
      <Stack.Screen name="qr" />
    </Stack>
  );
}
