import { View, type ViewProps } from 'react-native';

import { useTheme } from '@/theme';

/** Surface for grouped content. Lists of accounts/transactions use ListRow + Divider instead. */
export function Card({ style, padded = true, ...rest }: ViewProps & { padded?: boolean }) {
  const { colors, radius, space } = useTheme();
  return (
    <View
      style={[{ backgroundColor: colors.surface, borderRadius: radius.surface, borderWidth: 1, borderColor: colors.line, padding: padded ? space[4] : 0, overflow: 'hidden' }, style]}
      {...rest}
    />
  );
}
