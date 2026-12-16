import { Stack } from 'expo-router';

import { useTheme } from '@/theme';

export default function AppLayout() {
  const { colors } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'slide_from_right' }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="setup" options={{ gestureEnabled: false, animation: 'fade' }} />
      <Stack.Screen name="accept/index" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="payment/[id]" options={{ gestureEnabled: false, animation: 'fade_from_bottom' }} />
      <Stack.Screen name="qr" options={{ animation: 'fade_from_bottom' }} />
    </Stack>
  );
}
