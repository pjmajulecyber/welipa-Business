import { Pressable } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

/** Compact selectable control for filters and short option sets. 48dp touch target via hitSlop. */
export function Chip({ label, selected, onPress, icon, accessibilityLabel }: { label: string; selected?: boolean; onPress: () => void; icon?: IconName; accessibilityLabel?: string }) {
  const { colors, radius, space } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[1],
        minHeight: 36,
        paddingHorizontal: space[3],
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.line,
        backgroundColor: selected ? colors.primarySoft : pressed ? colors.surfaceAlt : colors.surface,
      })}>
      {icon ? <Icon name={icon} size={16} color={selected ? 'primary' : 'muted'} /> : null}
      <AppText variant="meta" weight="semibold" color={selected ? 'primary' : 'ink'}>
        {label}
      </AppText>
    </Pressable>
  );
}
