import { View } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';

import { useTheme } from '@/theme';

/** Contactless symbol: three arcs opening to the right, centred on (0,0). */
function Waves({ color, scale = 1, width = 3 }: { color: string; scale?: number; width?: number }) {
  return (
    <G transform={`scale(${scale})`}>
      <Path d="M-6 -7 A9 9 0 0 1 -6 7" stroke={color} strokeWidth={width} strokeLinecap="round" fill="none" />
      <Path d="M0 -12 A15 15 0 0 1 0 12" stroke={color} strokeWidth={width} strokeLinecap="round" fill="none" />
      <Path d="M6 -17 A21 21 0 0 1 6 17" stroke={color} strokeWidth={width} strokeLinecap="round" fill="none" />
    </G>
  );
}

/**
 * Static illustration of a contactless card held against the back of the phone.
 * No motion: the waiting state is told in words, not by pulsing graphics.
 */
export function ContactlessIllustration({ waiting = false, size = 220, badge }: { waiting?: boolean; size?: number; badge?: string }) {
  const { colors, fonts } = useTheme();
  const wave = waiting ? colors.primary : colors.muted;
  return (
    <View accessible={false} style={{ width: size, height: size * 0.82 }}>
      <Svg width="100%" height="100%" viewBox="0 0 220 180">
        {/* Soft backdrop */}
        <Circle cx={110} cy={92} r={84} fill={colors.primarySoft} />
        {/* Phone */}
        <Rect x={46} y={22} width={84} height={150} rx={14} fill={colors.ink} />
        <Rect x={52} y={30} width={72} height={134} rx={9} fill={colors.surface} />
        <Rect x={76} y={35} width={24} height={4} rx={2} fill={colors.line} />
        <G transform="translate(86 94)">
          <Waves color={wave} />
        </G>
        <Rect x={64} y={138} width={48} height={8} rx={4} fill={colors.line} />
        {/* Card, tilted, touching the phone */}
        <G transform="translate(112 58) rotate(-14)">
          <Rect x={0} y={0} width={92} height={60} rx={8} fill={colors.heroTop} />
          <Rect x={12} y={18} width={18} height={14} rx={3} fill={colors.heroAccent} />
          <G transform="translate(70 25)">
            <Waves color={colors.onHero} scale={0.55} width={4} />
          </G>
          <Rect x={12} y={44} width={44} height={5} rx={2.5} fill={colors.onHeroMuted} />
        </G>
        {badge ? (
          <G transform="translate(150 6)">
            <Rect x={0} y={0} width={60} height={22} rx={11} fill={colors.primary} />
            <SvgText x={30} y={15} fontSize={11} fontFamily={fonts.bold} fontWeight="700" letterSpacing={0.6} fill={colors.onPrimary} textAnchor="middle">
              {badge}
            </SvgText>
          </G>
        ) : null}
      </Svg>
    </View>
  );
}

/** Contactless symbol as an icon (primary colour), for buttons and quick actions. */
export function ContactlessIcon({ size = 24, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="-12 -20 40 40">
      <Waves color={color ?? colors.primary} width={3.2} />
    </Svg>
  );
}
