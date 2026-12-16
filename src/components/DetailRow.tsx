import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';

/** Label/value line for detail screens. Long values wrap under the label on narrow screens. */
export function DetailRow({ label, value, children, emphasis }: { label: string; value?: string | null; children?: ReactNode; emphasis?: boolean }) {
  const { space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: space[2], paddingVertical: space[2] }} accessible accessibilityLabel={value ? `${label}: ${value}` : label}>
      <AppText color="muted" style={{ flexShrink: 0, minWidth: 110 }}>
        {label}
      </AppText>
      <View style={{ flex: 1, alignItems: 'flex-end', minWidth: 120 }}>
        {children ?? (
          <AppText weight={emphasis ? 'bold' : 'semibold'} align="right" selectable tabular>
            {value ?? '—'}
          </AppText>
        )}
      </View>
    </View>
  );
}
