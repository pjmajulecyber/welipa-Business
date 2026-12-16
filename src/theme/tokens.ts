/**
 * Design tokens. Screens and components read these through `useTheme()`;
 * never hard-code colours elsewhere.
 */

export type ColorTokens = {
  background: string;
  surface: string;
  surfaceAlt: string;
  ink: string;
  muted: string;
  line: string;
  primary: string;
  onPrimary: string;
  primarySoft: string;
  success: string;
  successSoft: string;
  pending: string;
  pendingSoft: string;
  checking: string;
  checkingSoft: string;
  danger: string;
  dangerSoft: string;
  focus: string;
  scrim: string;
};

export const lightColors: ColorTokens = {
  background: '#F3F4F6',
  surface: '#FFFFFF',
  surfaceAlt: '#F8F7F9',
  ink: '#17131C',
  muted: '#5C5664',
  line: '#DDDAE1',
  primary: '#4A1B4F',
  onPrimary: '#FFFFFF',
  primarySoft: '#F1E8F2',
  success: '#12694A',
  successSoft: '#E2F1EA',
  pending: '#855400',
  pendingSoft: '#FAEFDB',
  checking: '#2F5577',
  checkingSoft: '#E3EBF3',
  danger: '#B3261E',
  dangerSoft: '#FAE4E2',
  focus: '#4A1B4F',
  scrim: 'rgba(23,19,28,0.45)',
};

/** Matching dark theme. Values chosen for WCAG AA on `surface` and `background`. */
export const darkColors: ColorTokens = {
  background: '#141217',
  surface: '#1F1B23',
  surfaceAlt: '#27222C',
  ink: '#F4F2F6',
  muted: '#B2ACB9',
  line: '#3A3441',
  primary: '#DDBFE1',
  onPrimary: '#2C0E30',
  primarySoft: '#3A2540',
  success: '#6FD3A6',
  successSoft: '#163428',
  pending: '#F2BE63',
  pendingSoft: '#3A2C12',
  checking: '#9CC2E6',
  checkingSoft: '#1C2C3B',
  danger: '#F59B93',
  dangerSoft: '#3E1D1B',
  focus: '#DDBFE1',
  scrim: 'rgba(0,0,0,0.6)',
};

/** 4-point grid. */
export const space = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
} as const;

export const radius = {
  surface: 12,
  control: 10,
  pill: 999,
} as const;

export const fonts = {
  regular: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semibold: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
} as const;

export type FontWeightName = keyof typeof fonts;

/** Type scale. Body is never below 16. `meta` (14) is reserved for timestamps and helper lines. */
export const type = {
  display: { fontSize: 32, lineHeight: 40 },
  title: { fontSize: 24, lineHeight: 32 },
  heading: { fontSize: 20, lineHeight: 28 },
  subheading: { fontSize: 18, lineHeight: 24 },
  body: { fontSize: 16, lineHeight: 24 },
  meta: { fontSize: 14, lineHeight: 20 },
  amountLarge: { fontSize: 32, lineHeight: 40 },
  amount: { fontSize: 18, lineHeight: 24 },
} as const;

export type TypeVariant = keyof typeof type;

/** Minimum touch target in dp. */
export const touch = 48;

export type Theme = {
  scheme: 'light' | 'dark';
  colors: ColorTokens;
  space: typeof space;
  radius: typeof radius;
  fonts: typeof fonts;
  type: typeof type;
  touch: number;
};

export const lightTheme: Theme = { scheme: 'light', colors: lightColors, space, radius, fonts, type, touch };
export const darkTheme: Theme = { scheme: 'dark', colors: darkColors, space, radius, fonts, type, touch };
