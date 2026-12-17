/**
 * Design tokens. Screens and components read these through `useTheme()`;
 * never hard-code colours elsewhere.
 */

import { Platform } from 'react-native';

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
  /** Flat deep brand surface for the one primary panel on a screen (heroTop = heroBottom: no gradient). */
  heroTop: string;
  heroBottom: string;
  onHero: string;
  onHeroMuted: string;
  heroAccent: string;
  /** Dividers and quiet fills on the brand panel. */
  heroLine: string;
  heroSoft: string;
  /** Status accents that read on the brand panel (up/paid, pending, down/failed). */
  heroPositive: string;
  heroWarning: string;
  heroNegative: string;
  /** Categorical chart slots, fixed order. Validated with the dataviz palette checks (light + dark). */
  chart1: string;
  chart2: string;
  chart3: string;
  chart4: string;
  /** Recessive chart grid lines. */
  grid: string;
  /** POS receipt paper: white with near-black ink in both schemes, like a printed slip. */
  receiptPaper: string;
  receiptInk: string;
  receiptMuted: string;
  receiptLine: string;
};

export const lightColors: ColorTokens = {
  background: '#F6F5F8',
  surface: '#FFFFFF',
  surfaceAlt: '#F3F1F5',
  ink: '#17131C',
  muted: '#5C5664',
  line: '#E2DFE6',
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
  heroTop: '#4A1B4F',
  heroBottom: '#4A1B4F',
  onHero: '#FFFFFF',
  onHeroMuted: '#E3CFE6',
  heroAccent: '#E7C8EC',
  heroLine: 'rgba(255,255,255,0.18)',
  heroSoft: 'rgba(255,255,255,0.10)',
  heroPositive: '#7EE2B0',
  heroWarning: '#F6C26B',
  heroNegative: '#FFA39B',
  chart1: '#8A4A95',
  chart2: '#257DE0',
  chart3: '#00B894',
  chart4: '#F2A600',
  grid: '#ECEAEF',
  receiptPaper: '#FFFFFF',
  receiptInk: '#111111',
  receiptMuted: '#3D3D3D',
  receiptLine: '#8A8A8A',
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
  heroTop: '#36163C',
  heroBottom: '#36163C',
  onHero: '#F7EEF8',
  onHeroMuted: '#CDB5D2',
  heroAccent: '#DDBFE1',
  heroLine: 'rgba(255,255,255,0.16)',
  heroSoft: 'rgba(255,255,255,0.08)',
  heroPositive: '#7EE2B0',
  heroWarning: '#F6C26B',
  heroNegative: '#FFA39B',
  chart1: '#A865B5',
  chart2: '#338CED',
  chart3: '#00A888',
  chart4: '#D28E05',
  grid: '#2E2934',
  receiptPaper: '#FFFFFF',
  receiptInk: '#111111',
  receiptMuted: '#3D3D3D',
  receiptLine: '#8A8A8A',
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

/** One corner radius for every surface and control; `pill` only for chips, pills and badges. */
const R = 12;
export const radius = {
  hero: R,
  surface: R,
  control: R,
  pill: 999,
} as const;

/**
 * Layout: three breakpoints, one page margin per breakpoint, two content widths.
 * compact < 600 (phones) · medium 600–1023 (tablets) · expanded ≥ 1024 (desktop web).
 */
export const layout = {
  medium: 600,
  expanded: 1024,
  margin: { compact: 16, medium: 24, expanded: 32 },
  /** Dashboards, lists and reports. */
  wide: 1200,
  /** Forms and detail pages. */
  narrow: 720,
  /** Gap between sections on a page, and between items in a grid. */
  sectionGap: 24,
  gridGap: 12,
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
  layout: typeof layout;
};

export const lightTheme: Theme = { scheme: 'light', colors: lightColors, space, radius, fonts, type, touch, layout };
export const darkTheme: Theme = { scheme: 'dark', colors: darkColors, space, radius, fonts, type, touch, layout };

/** Monospace face for POS receipt details (system fonts, no download). */
export const monoFont = Platform.select({ ios: 'Menlo', android: 'monospace', default: '"Courier New", Courier, ui-monospace, monospace' });
