import { useId, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme';

/** Deep plum brand surface with a subtle vertical gradient and a soft glow. Used once per screen at most. */
export function HeroSurface({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, radius, space } = useTheme();
  const id = useId().replace(/:/g, '');
  return (
    <View style={[{ borderRadius: radius.hero, overflow: 'hidden', backgroundColor: colors.heroBottom }, style]}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" accessible={false}>
        <Defs>
          <LinearGradient id={`g${id}`} x1="0" y1="0" x2="0.35" y2="1">
            <Stop offset="0" stopColor={colors.heroTop} />
            <Stop offset="1" stopColor={colors.heroBottom} />
          </LinearGradient>
          <RadialGradient id={`r${id}`} cx="0.92" cy="0.05" r="0.6">
            <Stop offset="0" stopColor={colors.heroAccent} stopOpacity="0.22" />
            <Stop offset="1" stopColor={colors.heroAccent} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#g${id})`} />
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#r${id})`} />
        <Circle cx="100%" cy="100%" r="90" fill={colors.onHero} fillOpacity="0.035" />
      </Svg>
      <View style={{ padding: space[5], gap: space[4] }}>{children}</View>
    </View>
  );
}
