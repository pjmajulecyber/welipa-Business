import { Pressable } from 'react-native';

import { useTheme, type ColorTokens } from '@/theme';

import { Icon, type IconName } from './Icon';

export function IconButton({
  icon,
  label,
  onPress,
  color = 'ink',
  selected,
}: {
  icon: IconName;
  /** Required: read by screen readers. */
  label: string;
  onPress: () => void;
  color?: keyof ColorTokens;
  selected?: boolean;
}) {
  const { touch, radius, colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        width: touch,
        height: touch,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.control,
        backgroundColor: pressed ? colors.primarySoft : 'transparent',
      })}>
      <Icon name={icon} color={color} />
    </Pressable>
  );
}
