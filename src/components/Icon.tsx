import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';

import { useTheme, type ColorTokens } from '@/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

/** Decorative by default (hidden from screen readers); the surrounding control carries the label. */
export function Icon({ name, size = 22, color = 'ink' }: { name: IconName; size?: number; color?: keyof ColorTokens }) {
  const theme = useTheme();
  return <Ionicons name={name} size={size} color={theme.colors[color]} accessibilityElementsHidden importantForAccessibility="no" />;
}
