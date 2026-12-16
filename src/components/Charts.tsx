import { useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { formatMoney } from '@/lib/money';
import { useTheme, type ColorTokens } from '@/theme';

import { AppText } from './AppText';

/** Fixed categorical order for payment methods. Colour follows the entity, never its rank. */
export const METHOD_SLOT: Record<string, keyof ColorTokens> = { MOBILE_MONEY: 'chart1', QR: 'chart2', CARD_SOFTPOS: 'chart3', PAYMENT_LINK: 'chart4' };

/** Geometry only. Labels always go through formatMoney. */
const n = (v: string) => Number(v) || 0;


function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

function compact(v: number) {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}K`;
  return String(Math.round(v));
}

/**
 * Single-series column chart (one hue, the latest bar emphasised). Press or hover a column to
 * read its exact value; the selected value is announced to screen readers.
 * Pure flow layout: a y-axis column beside the plot, one flex column per bar (which is also its hit
 * target), and a row of tick labels below. Nothing is absolutely positioned, so labels never sit on
 * the bars and the chart always fits its container.
 */
export function ColumnChart({ data, currency, height = 168, label, highlightLast = true }: { data: { key: string; label: string; value: string; count?: number }[]; currency: string; height?: number; label: string; highlightLast?: boolean }) {
  const { colors, space } = useTheme();
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const max = niceMax(Math.max(...data.map((d) => n(d.value)), 0));
  const shown = sel ?? (highlightLast ? data.length - 1 : null);
  const slot = data.length && w ? w / data.length : 0;
  const gapX = slot > 16 ? Math.min(12, slot * 0.4) : 2;
  // Label buckets: each bucket spans `every` columns and is labelled at its last column, so a label
  // always has at least ~44px of its own room.
  const every = slot > 0 ? Math.max(1, Math.ceil(44 / slot)) : 1;
  const buckets: { from: number; to: number }[] = [];
  for (let end = data.length - 1; end >= 0; end -= every) buckets.unshift({ from: Math.max(0, end - every + 1), to: end });
  const cur = shown !== null ? data[shown] : undefined;
  return (
    <View accessibilityLabel={label} style={{ gap: space[3] }}>
      <View style={{ minHeight: 44 }} accessibilityLiveRegion="polite">
        {cur ? (
          <>
            <AppText variant="meta" color="muted">
              {cur.label}
              {cur.count !== undefined ? ` · ${cur.count} payments` : ''}
            </AppText>
            <AppText variant="subheading" weight="bold" tabular>
              {formatMoney(cur.value, currency)}
            </AppText>
          </>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <View style={{ height, justifyContent: 'space-between', alignItems: 'flex-end' }} aria-hidden>
          <AppText variant="meta" color="muted" allowFontScaling={false} style={{ fontSize: 11, lineHeight: 14 }}>
            {compact(max)}
          </AppText>
          <AppText variant="meta" color="muted" allowFontScaling={false} style={{ fontSize: 11, lineHeight: 14 }}>
            0
          </AppText>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: space[2] }}>
          <View
            onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
            style={{ height, flexDirection: 'row', alignItems: 'stretch', borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.grid, borderStyle: 'dashed' }}>
            {data.map((d, i) => {
              const active = i === shown;
              const pct = Math.max(0, Math.min(100, (n(d.value) / max) * 100));
              return (
                <Pressable
                  key={d.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${d.label}: ${formatMoney(d.value, currency)}`}
                  onPress={() => setSel(i)}
                  onHoverIn={() => setSel(i)}
                  style={{ flex: 1, minWidth: 0, justifyContent: 'flex-end', paddingHorizontal: gapX / 2 }}>
                  {pct > 0 ? <View style={{ height: `${pct}%`, maxWidth: 28, width: '100%', alignSelf: 'center', borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: active ? colors.primary : colors.chart1, opacity: active ? 1 : 0.5 }} /> : null}
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row' }} aria-hidden>
            {buckets.map((b) => {
              const d = data[b.to];
              return (
                <View key={b.to} style={{ flex: b.to - b.from + 1, minWidth: 0, alignItems: 'flex-end' }}>
                  <AppText variant="meta" color={b.to === shown ? 'ink' : 'muted'} weight={b.to === shown ? 'semibold' : 'regular'} allowFontScaling={false} style={{ fontSize: 11, lineHeight: 14, textAlign: 'right' }}>
                    {d ? d.label.split(' ')[0] : ''}
                  </AppText>
                </View>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
}

/**
 * Part-of-whole for up to four fixed categories: one stacked bar with 2px gaps, then a legend
 * that labels every segment directly with its share and amount (identity is never colour alone).
 */
export function ShareBar({ items, currency, label }: { items: { key: string; label: string; value: string; count: number }[]; currency: string; label: string }) {
  const { colors, space } = useTheme();
  const total = items.reduce((a, x) => a + n(x.value), 0);
  return (
    <View style={{ gap: space[3] }} accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', height: 12, gap: 2 }}>
        {total > 0 ? items.filter((x) => n(x.value) > 0).map((x) => <View key={x.key} style={{ flex: n(x.value) / total, borderRadius: 3, backgroundColor: colors[METHOD_SLOT[x.key] ?? 'chart1'] }} />) : <View style={{ flex: 1, borderRadius: 3, backgroundColor: colors.surfaceAlt }} />}
      </View>
      <View style={{ gap: space[2] }}>
        {items.map((x) => {
          const pct = total > 0 ? Math.round((n(x.value) / total) * 100) : 0;
          return (
            <View key={x.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 28 }} accessible accessibilityLabel={`${x.label}, ${pct} percent, ${formatMoney(x.value, currency)}, ${x.count} payments`}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colors[METHOD_SLOT[x.key] ?? 'chart1'] }} />
              <AppText style={{ flex: 1, minWidth: 0 }}>
                {x.label}
              </AppText>
              <AppText variant="meta" color="muted" tabular>
                {pct}%
              </AppText>
              <AppText weight="semibold" tabular align="right">
                {formatMoney(x.value, currency)}
              </AppText>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Ranked horizontal bars (one hue) for comparing branches or cashiers. Every bar is labelled. */
export function RankBars({ items, currency, label, max: maxItems = 6 }: { items: { key: string; label: string; value: string; count: number }[]; currency: string; label: string; max?: number }) {
  const { colors, radius, space } = useTheme();
  const top = items.slice(0, maxItems);
  const max = Math.max(...top.map((x) => n(x.value)), 1);
  return (
    <View style={{ gap: space[3] }} accessibilityLabel={label}>
      {top.map((x, i) => (
        <View key={x.key} style={{ gap: 6 }} accessible accessibilityLabel={`${x.label}: ${formatMoney(x.value, currency)}, ${x.count} payments`}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[2] }}>
            <AppText style={{ flex: 1, minWidth: 0 }} weight={i === 0 ? 'semibold' : 'regular'}>
              {x.label}
            </AppText>
            <AppText weight="semibold" tabular>
              {formatMoney(x.value, currency)}
            </AppText>
          </View>
          <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt }}>
            <View style={{ width: `${Math.min(100, Math.max(2, (n(x.value) / max) * 100))}%`, height: '100%', borderRadius: radius.pill, backgroundColor: colors.chart1, opacity: i === 0 ? 1 : 0.65 }} />
          </View>
          <AppText variant="meta" color="muted">
            {x.count} payments
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** Tiny trend line for the hero card. Decorative; the figures beside it carry the meaning. */
export function Sparkline({ values, width = 120, height = 40, color }: { values: string[]; width?: number; height?: number; color: string }) {
  const nums = values.map(n);
  const max = Math.max(...nums, 1);
  const step = nums.length > 1 ? width / (nums.length - 1) : width;
  const pts = nums.map((v, i) => [i * step, height - 4 - (v / max) * (height - 8)] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  return (
    <Svg width={width} height={height} aria-hidden>
      <Path d={`${d}L${width},${height}L0,${height}Z`} fill={color} fillOpacity={0.12} />
      <Path d={d} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      {last ? <Rect x={last[0] - 4} y={last[1] - 4} width={8} height={8} rx={4} fill={color} /> : null}
    </Svg>
  );
}
