import type { ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeInDown, FadeOut, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useReducedMotion } from '@/lib/useReducedMotion';

/**
 * Entrance for a block of content: a short fade and rise, staggered by `index`.
 * Rendered instantly when the user prefers reduced motion.
 */
export function Reveal({ children, index = 0, style }: { children: ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  if (reduced) return <Animated.View style={style}>{children}</Animated.View>;
  return (
    <Animated.View entering={FadeInDown.duration(380).delay(Math.min(index, 8) * 55).springify().damping(18)} exiting={FadeOut.duration(150)} style={style}>
      {children}
    </Animated.View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Pressable with a gentle scale on press. Falls back to opacity when motion is reduced. */
export function PressableScale({ children, style, disabled, ...rest }: Omit<PressableProps, 'style' | 'children'> & { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }], opacity: opacity.value }));
  return (
    <AnimatedPressable
      disabled={disabled}
      onPressIn={() => {
        if (reduced) opacity.set(withTiming(0.7, { duration: 80 }));
        else scale.set(withSpring(0.965, { damping: 20, stiffness: 400 }));
      }}
      onPressOut={() => {
        opacity.set(withTiming(1, { duration: 120 }));
        scale.set(withSpring(1, { damping: 16, stiffness: 300 }));
      }}
      style={[style, animated, disabled ? { opacity: 0.5 } : null]}
      {...rest}>
      {children}
    </AnimatedPressable>
  );
}
