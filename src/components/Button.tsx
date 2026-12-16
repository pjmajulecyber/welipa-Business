import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

export type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  variant?: Variant;
  icon?: IconName;
  loading?: boolean;
  /** Stretch to the container width. Default true. */
  block?: boolean;
  compact?: boolean;
};

export function Button({ label, variant = 'primary', icon, loading, disabled, block = true, compact, accessibilityLabel, ...rest }: ButtonProps) {
  const { colors, radius, touch, space } = useTheme();
  const inactive = disabled || loading;
  const bg = { primary: colors.primary, secondary: colors.surface, ghost: 'transparent', danger: colors.danger }[variant];
  const fg = ({ primary: 'onPrimary', secondary: 'primary', ghost: 'primary', danger: 'onPrimary' } as const)[variant];
  const border = variant === 'secondary' ? colors.line : 'transparent';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      hitSlop={compact ? 4 : 0}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: compact ? 40 : touch,
          paddingHorizontal: compact ? space[3] : space[5],
          backgroundColor: bg,
          borderColor: border,
          borderRadius: radius.control,
          alignSelf: block ? 'stretch' : 'flex-start',
          opacity: inactive ? 0.5 : pressed ? 0.85 : 1,
        },
      ]}
      {...rest}>
      <View style={styles.row}>
        {loading ? <ActivityIndicator color={colors[fg]} /> : icon ? <Icon name={icon} size={20} color={fg} /> : null}
        <AppText weight="semibold" color={fg} align="center">
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
});
