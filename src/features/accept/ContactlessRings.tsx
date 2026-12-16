import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';

import { Icon } from '@/components';
import { useReducedMotion } from '@/lib/useReducedMotion';
import { useTheme } from '@/theme';

function Ring({ delay, size, active }: { delay: number; size: number; active: boolean }) {
  const { colors } = useTheme();
  const p = useSharedValue(0);
  useEffect(() => {
    if (!active) {
      cancelAnimation(p);
      p.value = 0;
      return;
    }
    p.value = withDelay(delay, withRepeat(withTiming(1, { duration: 2200, easing: Easing.out(Easing.quad) }), -1, false));
  }, [active, delay, p]);
  const style = useAnimatedStyle(() => ({ opacity: active ? 0.55 * (1 - p.value) : 0, transform: [{ scale: 0.55 + p.value * 0.6 }] }));
  return <Animated.View style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: colors.primary }, style]} />;
}

/** "Tap here" prompt. Pulses while waiting for a card; static when motion is reduced. */
export function ContactlessRings({ active, size = 220 }: { active: boolean; size?: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const animate = active && !reduced;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible={false}>
      <Ring delay={0} size={size} active={animate} />
      <Ring delay={730} size={size} active={animate} />
      <Ring delay={1460} size={size} active={animate} />
      <View style={{ width: size * 0.46, height: size * 0.46, borderRadius: size * 0.23, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line }}>
        <Icon name="wifi" size={size * 0.2} color="primary" />
      </View>
    </View>
  );
}
