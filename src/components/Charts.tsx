import { useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';

import { formatMoney } from '@/lib/money';
import { useTheme, type ColorTokens } from '@/theme';

import { AppText } from './AppText';

/** Fixed categorical order for payment methods. Colour follows the entity, never its rank. */
export const METHOD_SLOT: Record<string, keyof ColorTokens> = { MOBILE_MONEY: 'chart1', QR: 'chart2', CARD_SOFTPOS: 'chart3', PAYMENT_LINK: 'chart4' };

/** Geometry only. Labels always go through formatMoney. */
const n = (v: string) => Number(v) || 0;

/** Bar with rounded top corners (4px) and a square base on the baseline. */
function barPath(x: number, y: number, w: number, h: number, r = 4) {
  const rr = Math.min(r, w / 2, h);
  if (h <= 0) return '';
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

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
 */
export function ColumnChart({ data, currency, height = 168, label, highlightLast = true }: { data: { key: string; label: string; value: string; count?: number }[]; currency: string; height?: number; label: string; highlightLast?: boolean }) {
  const { colors, space } = useTheme();
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const max = niceMax(Math.max(...data.map((d) => n(d.value)), 0));
  const axisW = 36;
  const plotW = Math.max(0, w - axisW);
  const slot = data.length ? plotW / data.length : 0;
  const barW = Math.max(6, Math.min(28, slot * 0.56));
  const plotH = height - 24;
  const shown = sel ?? (highlightLast ? data.length - 1 : null);
  // Keep tick labels legible: label every n-th column when columns get narrow (the selected one always).
  const every = slot > 0 ? Math.max(1, Math.ceil(40 / slot)) : 1;
  const cur = shown !== null ? data[shown] : undefined;
  return (
    <View accessibilityLabel={label} style={{ gap: space[2] }}>
      <View style={{ minHeight: 40 }} accessibilityLiveRegion="polite">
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
      <View onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)} style={{ height }}>
        {w > 0 ? (
          <>
            <Svg width={w} height={height} aria-hidden>
              {[0, 0.5, 1].map((f) => (
                <Line key={f} x1={axisW} x2={w} y1={plotH - plotH * f + 0.5} y2={plotH - plotH * f + 0.5} stroke={colors.grid} strokeWidth={1} />
              ))}
              {data.map((d, i) => {
                const h = (n(d.value) / max) * (plotH - 4);
                const x = axisW + i * slot + (slot - barW) / 2;
                const active = i === shown;
                return <Path key={d.key} d={barPath(x, plotH - h, barW, h)} fill={active ? colors.primary : colors.chart1} fillOpacity={active ? 1 : 0.55} />;
              })}
            </Svg>
            {[0, 0.5, 1].map((f) => (
              <AppText key={f} variant="meta" color="muted" allowFontScaling={false} style={{ position: 'absolute', left: 0, top: plotH - plotH * f - 10, fontSize: 11 }}>
                {compact(max * f)}
              </AppText>
            ))}
            <View style={{ position: 'absolute', left: axisW, right: 0, top: 0, bottom: 0, flexDirection: 'row' }}>
              {data.map((d, i) => (
                <Pressable
                  key={d.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${d.label}: ${formatMoney(d.value, currency)}`}
                  onPress={() => setSel(i)}
                  onHoverIn={() => setSel(i)}
                  style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', overflow: 'visible' }}>
                  <AppText variant="meta" color={i === shown ? 'ink' : 'muted'} weight={i === shown ? 'semibold' : 'regular'} allowFontScaling={false} style={{ fontSize: 11, position: 'absolute', bottom: 0, left: '50%', width: 44, marginLeft: -22, textAlign: 'center' }}>
                    {i === shown || (data.length - 1 - i) % every === 0 ? d.label.split(' ')[0] : ''}
                  </AppText>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Part-of-whole for up to four fixed categories: one stacked bar with 2px gaps, then a legend
 * that labels every segment directly with its share and amount (identity is never colour alone).
 */
export function ShareBar({ items, currency, label }: { items: { key: string; label: string; value: string; count: number }[]; currency: string; label: string }) {
  const { colors, radius, space } = useTheme();
  const total = items.reduce((a, x) => a + n(x.value), 0);
  return (
    <View style={{ gap: space[3] }} accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', height: 12, gap: 2, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: colors.surfaceAlt }}>
        {total > 0 ? items.map((x) => <View key={x.key} style={{ flex: n(x.value) / total, backgroundColor: colors[METHOD_SLOT[x.key] ?? 'chart1'] }} />) : null}
      </View>
      <View style={{ gap: space[2] }}>
        {items.map((x) => {
          const pct = total > 0 ? Math.round((n(x.value) / total) * 100) : 0;
          return (
            <View key={x.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 28 }} accessible accessibilityLabel={`${x.label}, ${pct} percent, ${formatMoney(x.value, currency)}, ${x.count} payments`}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colors[METHOD_SLOT[x.key] ?? 'chart1'] }} />
              <AppText style={{ flex: 1 }} numberOfLines={1}>
                {x.label}
              </AppText>
              <AppText variant="meta" color="muted" tabular>
                {pct}%
              </AppText>
              <AppText weight="semibold" tabular style={{ minWidth: 104, textAlign: 'right' }}>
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
            <AppText numberOfLines={1} style={{ flex: 1 }} weight={i === 0 ? 'semibold' : 'regular'}>
              {x.label}
            </AppText>
            <AppText weight="semibold" tabular>
              {formatMoney(x.value, currency)}
            </AppText>
          </View>
          <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, overflow: 'hidden' }}>
            <View style={{ width: `${Math.max(2, (n(x.value) / max) * 100)}%`, height: '100%', borderRadius: radius.pill, backgroundColor: colors.chart1, opacity: i === 0 ? 1 : 0.65 }} />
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
