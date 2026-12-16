import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

/**
 * The one primary panel on a screen: a flat deep-brand block (no gradient, no decorative layer).
 * Content sits in normal flow; the panel's height comes from its content.
 */
export function HeroSurface({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, radius, space } = useTheme();
  return <View style={[{ borderRadius: radius.hero, backgroundColor: colors.heroTop, padding: space[5], gap: space[4] }, style]}>{children}</View>;
}
