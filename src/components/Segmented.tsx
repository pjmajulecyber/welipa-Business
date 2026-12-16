import { Pressable, View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';

function Option({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors, radius, space } = useTheme();
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={label} onPress={onPress} style={{ flexGrow: 1, flexShrink: 0, flexBasis: 'auto', minWidth: 64 }}>
      {({ pressed }) => (
        <View style={{ flexGrow: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[2], paddingVertical: space[1], borderRadius: radius.control - 4, borderWidth: 1, backgroundColor: selected ? colors.surface : pressed ? colors.line : colors.surfaceAlt, borderColor: selected ? colors.line : colors.surfaceAlt }}>
          <AppText variant="meta" weight="semibold" color={selected ? 'ink' : 'muted'} align="center">
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}

/**
 * Segmented control. The selected option carries its own raised background (no separate
 * indicator layer). Options take their label's width and share the spare room; when the labels do
 * not fit on one line (narrow phones, large text) the options wrap onto a second row instead of
 * overflowing into each other.
 */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const { colors, radius } = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', gap: 4, backgroundColor: colors.surfaceAlt, borderRadius: radius.control, padding: 3, borderWidth: 1, borderColor: colors.line }}>
      {options.map((o) => (
        <Option key={o.value} label={o.label} selected={o.value === value} onPress={() => onChange(o.value)} />
      ))}
    </View>
  );
}
