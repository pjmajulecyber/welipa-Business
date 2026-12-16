import { useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';

import { useReducedMotion } from '@/lib/useReducedMotion';
import { useTheme } from '@/theme';

import { AppText } from './AppText';

/** Segmented control with a sliding indicator. */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const { colors, radius } = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const segW = options.length ? (width - 8) / options.length : 0;
  const indicator = useAnimatedStyle(() => ({ transform: [{ translateX: reduced ? index * segW : withSpring(index * segW, { damping: 20, stiffness: 220 }) }] }), [index, segW, reduced]);
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={{ flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: radius.control + 2, padding: 4, borderWidth: 1, borderColor: colors.line }}>
      {width > 0 ? <Animated.View style={[{ position: 'absolute', top: 4, bottom: 4, left: 4, width: segW, borderRadius: radius.control, backgroundColor: colors.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 }, indicator]} /> : null}
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => onChange(o.value)} style={{ flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
            <AppText variant="meta" weight="semibold" color={selected ? 'ink' : 'muted'} numberOfLines={1}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}
