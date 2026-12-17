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
 * Line-art Tap to Pay illustration for the brand dome: a reader target with the contactless symbol
 * and a card marked PAY held up to it. Drawn in `onHero` on `heroTop`; static (no motion).
 */
export function TapLineArt({ width = 280, label }: { width?: number; label: string }) {
  const { colors, fonts } = useTheme();
  const ink = colors.onHero;
  const fill = colors.heroTop;
  const line = {
    stroke: ink,
    strokeWidth: 3,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width, height: (width * 197) / 262 }}>
      <Svg width="100%" height="100%" viewBox="20 18 262 197">
        <Circle cx={100} cy={96} r={68} fill="none" {...line} />
        <G transform="translate(84 96)">
          <Waves color={ink} scale={1.9} width={1.8} />
        </G>
        <G transform="translate(126 112) rotate(-18)">
          {/* Fingers behind the card, palm and cuff */}
          <Rect x={86} y={3} width={34} height={13} rx={6.5} fill={fill} {...line} />
          <Rect x={86} y={18} width={36} height={13} rx={6.5} fill={fill} {...line} />
          <Rect x={86} y={33} width={34} height={13} rx={6.5} fill={fill} {...line} />
          <Rect x={86} y={48} width={30} height={13} rx={6.5} fill={fill} {...line} />
          <Path d="M52 100 L54 78 Q58 58 80 56 L108 56 Q118 58 116 72 L112 100" fill={fill} {...line} />
          <Rect x={46} y={98} width={72} height={18} rx={4} fill={fill} {...line} />
          {/* Card */}
          <Rect x={0} y={0} width={104} height={66} rx={9} fill={fill} {...line} />
          <Rect x={12} y={14} width={18} height={14} rx={3} fill="none" {...line} strokeWidth={2} />
          <SvgText x={13} y={52} fontSize={15} fontFamily={fonts.bold} fontWeight="700" letterSpacing={1} fill={ink}>
            {label}
          </SvgText>
          <G transform="translate(70 22)">
            <Waves color={ink} scale={0.5} width={4.4} />
          </G>
          {/* Thumb over the card */}
          <Path d="M64 98 L66 52 Q68 42 77 42 Q86 42 86 52 L86 78" fill={fill} {...line} />
        </G>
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
