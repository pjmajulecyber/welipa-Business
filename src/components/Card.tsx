import { View, type ViewProps } from 'react-native';

import { useTheme } from '@/theme';

/**
 * Bordered surface for grouped content that belongs together (a list, a chart, a form).
 * Not every block needs one: use `Section` with whitespace and dividers elsewhere.
 * Height always comes from content; nothing inside is clipped.
 */
export function Card({ style, padded = true, ...rest }: ViewProps & { padded?: boolean }) {
  const { colors, radius, space } = useTheme();
  return <View style={[{ backgroundColor: colors.surface, borderRadius: radius.surface, borderWidth: 1, borderColor: colors.line, padding: padded ? space[4] : 0 }, style]} {...rest} />;
}
