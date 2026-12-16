import { View, type DimensionValue } from 'react-native';

import { useTheme } from '@/theme';

/** Static placeholder block while data loads (no pulsing: the app keeps ordinary screens still). */
export function Skeleton({ width = '100%', height = 16 }: { width?: DimensionValue; height?: number }) {
  const { colors, radius } = useTheme();
  return <View accessible={false} style={{ width, height, borderRadius: radius.control / 2, backgroundColor: colors.line }} />;
}
