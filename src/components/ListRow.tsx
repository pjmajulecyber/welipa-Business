import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

export type ListRowProps = {
  leading?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  chevron?: boolean;
  disabled?: boolean;
};

export function ListRow({ leading, title, subtitle, trailing, onPress, accessibilityLabel, accessibilityHint, chevron, disabled }: ListRowProps) {
  const { colors, space, touch } = useTheme();
  const content = (
    <View style={[styles.row, { minHeight: touch + 16, paddingHorizontal: space[4], paddingVertical: space[3], gap: space[3] }]}>
      {leading}
      <View style={styles.main}>
        <View style={styles.top}>
          <AppText weight="semibold" style={styles.title}>
            {title}
          </AppText>
          {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
        </View>
        {typeof subtitle === 'string' ? (
          <AppText variant="meta" color="muted">
            {subtitle}
          </AppText>
        ) : (
          subtitle
        )}
      </View>
      {chevron ? <Icon name="chevron-forward" size={18} color="muted" /> : null}
    </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={accessibilityLabel}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ backgroundColor: pressed ? colors.surfaceAlt : 'transparent', opacity: disabled ? 0.6 : 1 })}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  main: { flex: 1, minWidth: 0, gap: 2 },
  // Title and trailing share a line when they fit; otherwise the trailing item (amount, pill)
  // wraps under the title instead of being squeezed or overflowing.
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 8, rowGap: 4 },
  title: { flexGrow: 1, flexShrink: 1, flexBasis: 96, minWidth: 0 },
  trailing: { alignItems: 'flex-end', flexShrink: 0, maxWidth: '100%', marginLeft: 'auto' },
});
