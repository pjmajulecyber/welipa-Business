import { Platform, Pressable, Switch, View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';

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
      <View style={{ flex: 1, gap: 2 }}>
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
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        importantForAccessibility="no"
        accessibilityElementsHidden
        trackColor={{ false: colors.line, true: colors.primary }}
        thumbColor={colors.surface}
        ios_backgroundColor={colors.line}
        // WEB PREVIEW ONLY: react-native-web's Switch ignores thumbColor when on and uses its own teal.
        {...(Platform.OS === 'web' ? ({ activeThumbColor: colors.surface } as object) : {})}
      />
    </Pressable>
  );
}
