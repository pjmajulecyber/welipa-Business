import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';

/**
 * Label/value line for detail screens. Label and value take their natural widths; when both do not
 * fit on one line (narrow screens, large text) the value moves under the label, right-aligned.
 */
export function DetailRow({ label, value, children, emphasis }: { label: string; value?: string | null; children?: ReactNode; emphasis?: boolean }) {
  const { space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: space[2], paddingVertical: space[2] }} accessible accessibilityLabel={value ? `${label}: ${value}` : label}>
      <AppText color="muted" style={{ flexGrow: 0, flexShrink: 1, flexBasis: 'auto', maxWidth: '100%' }}>
        {label}
      </AppText>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 'auto', maxWidth: '100%', alignItems: 'flex-end' }}>
        {children ?? (
          <AppText weight={emphasis ? 'bold' : 'semibold'} align="right" selectable tabular style={{ maxWidth: '100%' }}>
            {value ?? '—'}
          </AppText>
        )}
      </View>
    </View>
  );
}
