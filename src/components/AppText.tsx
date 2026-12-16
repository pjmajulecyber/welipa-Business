import { Platform, Text, type TextProps, type TextStyle } from 'react-native';

import { useTheme, type ColorTokens, type FontWeightName, type TypeVariant } from '@/theme';

export type AppTextProps = TextProps & {
  variant?: TypeVariant;
  weight?: FontWeightName;
  color?: keyof ColorTokens;
  /** Tabular numerals for amounts and references. */
  tabular?: boolean;
  align?: TextStyle['textAlign'];
};

/** All text goes through this so fonts, sizes and colours come from tokens and scale with system font size. */
/** Web only: marks text that keeps its size whatever the system text size (read by the layout audit). */
const NO_SCALE = Platform.OS === 'web' ? ({ dataSet: { noscale: '1' } } as object) : {};

export function AppText({ variant = 'body', weight, color = 'ink', tabular, align, style, ...rest }: AppTextProps) {
  const theme = useTheme();
  const isAmount = variant === 'amount' || variant === 'amountLarge';
  const w: FontWeightName = weight ?? (isAmount ? 'bold' : variant === 'title' || variant === 'display' || variant === 'heading' ? 'bold' : variant === 'subheading' ? 'semibold' : 'regular');
  return (
    <Text
      maxFontSizeMultiplier={2}
      style={[
        theme.type[variant],
        { fontFamily: theme.fonts[w], color: theme.colors[color], textAlign: align },
        (tabular || isAmount) && { fontVariant: ['tabular-nums'] },
        style,
      ]}
      {...(rest.allowFontScaling === false ? NO_SCALE : null)}
      {...rest}
    />
  );
}
