import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { useTheme } from '@/theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const DEFAULT_SIZE = 96;
/** Checkmark inside a 96×96 box; CHECK_LENGTH is its stroke length, used to draw it in. */
const CHECK = 'M29 49.5 L42.5 63 L68 35.5'; // in a 96×96 box
const CHECK_LENGTH = 58;

/**
 * Green success circle whose checkmark draws itself once. The only prominent animation in the
 * app, and shown only for a confirmed payment. Static when the user prefers reduced motion.
 */
export function SuccessMark({ label, size: SIZE = DEFAULT_SIZE }: { label: string; size?: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const circle = useSharedValue(reduced ? 1 : 0);
  const draw = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      circle.set(1);
      draw.set(1);
      return;
    }
    circle.set(withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic) }));
    draw.set(withDelay(200, withTiming(1, { duration: 440, easing: Easing.inOut(Easing.cubic) })));
  }, [reduced, circle, draw]);

  const circleStyle = useAnimatedStyle(() => ({ opacity: circle.get(), transform: [{ scale: 0.86 + circle.get() * 0.14 }] }));
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: CHECK_LENGTH * (1 - draw.get()) }));

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: SIZE * 1.3, height: SIZE * 1.3, borderRadius: (SIZE * 1.3) / 2, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View testID="success-mark" style={[{ width: SIZE, height: SIZE }, circleStyle]}>
        <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${DEFAULT_SIZE} ${DEFAULT_SIZE}`}>
          <Circle cx={DEFAULT_SIZE / 2} cy={DEFAULT_SIZE / 2} r={DEFAULT_SIZE / 2} fill={colors.success} />
          <AnimatedPath d={CHECK} stroke={colors.onPrimary} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={CHECK_LENGTH} animatedProps={checkProps} />
        </Svg>
      </Animated.View>
    </View>
  );
}
