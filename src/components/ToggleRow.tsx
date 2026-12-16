import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useReducedMotion } from '@/lib/useReducedMotion';
import { useTheme } from '@/theme';

import { AppText } from './AppText';

const TRACK_W = 44;
const TRACK_H = 26;
const PAD = 3;
const THUMB = TRACK_H - PAD * 2;

/**
 * Visual on/off switch. The thumb is a child of the track and moves with a transform, so it never
 * leaves the track's box. Purely visual: the row around it is the accessible switch.
 */
export function SwitchTrack({ value, disabled }: { value: boolean; disabled?: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const p = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    p.set(reduced ? (value ? 1 : 0) : withTiming(value ? 1 : 0, { duration: 160 }));
  }, [value, reduced, p]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(p.value, [0, 1], [colors.line, colors.primary]) }));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: p.value * (TRACK_W - THUMB - PAD * 2) }] }));
  return (
    <Animated.View style={[{ width: TRACK_W, height: TRACK_H, borderRadius: TRACK_H / 2, padding: PAD, opacity: disabled ? 0.5 : 1 }, track]}>
      <Animated.View style={[{ width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: colors.surface }, thumb]} />
    </Animated.View>
  );
}

/** Row with a label, optional description and an on/off switch. The whole row is the target. */
export function ToggleRow({ label, description, value, onChange, disabled, badge }: { label: string; description?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; badge?: string }) {
  const { colors, space, touch } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: touch + 8, paddingHorizontal: space[4], paddingVertical: space[3], backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <AppText>{label}</AppText>
        {description ? (
          <AppText variant="meta" color="muted">
            {description}
          </AppText>
        ) : null}
        {badge ? (
          <AppText variant="meta" weight="semibold" color="muted">
            {badge}
          </AppText>
        ) : null}
      </View>
      <SwitchTrack value={value} disabled={disabled} />
    </Pressable>
  );
}
