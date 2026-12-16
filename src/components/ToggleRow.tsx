import { Pressable, View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';

const TRACK_W = 44;
const TRACK_H = 26;
const PAD = 3;
const THUMB = TRACK_H - PAD * 2;

/**
 * Visual on/off switch. The thumb is a child of the track (flow layout), so it never leaves the
 * track's box. State changes are immediate. Purely visual: the row around it is the accessible switch.
 */
export function SwitchTrack({ value, disabled }: { value: boolean; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: TRACK_W, height: TRACK_H, borderRadius: TRACK_H / 2, padding: PAD, alignItems: value ? 'flex-end' : 'flex-start', backgroundColor: value ? colors.primary : colors.line, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: colors.surface }} />
    </View>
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
