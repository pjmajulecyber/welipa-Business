import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { AppText } from '@/components';
import { formatMoney } from '@/lib/money';
import { usePrefs } from '@/state/prefs';
import { useTheme } from '@/theme';

/** `label` is the short axis label (e.g. "Mon"); `full` names the day in the readout. */
export type SalesPoint = { key: string; label: string; full?: string; value: string; count: number };

const n = (v: string) => Number(v) || 0;

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 1.5 ? 1.5 : m <= 2 ? 2 : m <= 3 ? 3 : m <= 5 ? 5 : m <= 6 ? 6 : 10) * p;
}

function compact(v: number) {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}K`;
  return String(Math.round(v));
}

/** Smooth path through the points (horizontal-tangent cubic segments; never overshoots below 0). */
function smooth(pts: [number, number][]) {
  return pts.map(([x, y], i) => {
    if (i === 0) return `M${x.toFixed(1)},${y.toFixed(1)}`;
    const [px, py] = pts[i - 1] as [number, number];
    const mx = (px + x) / 2;
    return `C${mx.toFixed(1)},${py.toFixed(1)} ${mx.toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`;
  }).join('');
}

const AXIS_W = 40;
const TOP = 40; // room for the value label above the selected point
const BOTTOM = 26; // room for the day labels

/**
 * Confirmed sales per day as one smooth line with a light area under it. Static: nothing animates.
 * Press or hover anywhere on the plot to read a day's exact value (drawn in the chart, above the
 * point); the latest day is selected by default. One series, so no legend.
 */
export function SalesLineChart({ data, currency, label, height = 200 }: { data: SalesPoint[]; currency: string; label: string; height?: number }) {
  const { t } = useTranslation();
  const { colors, space, fonts } = useTheme();
  const hide = usePrefs((s) => s.hideBalances);
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const shown = sel ?? data.length - 1;
  const max = niceMax(Math.max(...data.map((d) => n(d.value)), 0));
  // Right inset so the last day's label and marker are never cut off.
  const plotW = Math.max(0, w - AXIS_W - 8 - 18);
  const plotH = height - TOP - BOTTOM;
  const x = (i: number) => AXIS_W + 8 + (data.length > 1 ? (i / (data.length - 1)) * plotW : plotW / 2);
  const y = (v: number) => TOP + plotH - (v / max) * plotH;
  const pts = data.map((d, i) => [x(i), y(n(d.value))] as [number, number]);
  const line = pts.length ? smooth(pts) : '';
  const area = pts.length ? `${line}L${(pts[pts.length - 1] as [number, number])[0].toFixed(1)},${TOP + plotH}L${(pts[0] as [number, number])[0].toFixed(1)},${TOP + plotH}Z` : '';
  const ticks = [0, max / 3, (2 * max) / 3, max];

  const pick = (lx: number) => {
    if (!data.length || plotW <= 0) return;
    const i = Math.round(((lx - AXIS_W - 8) / plotW) * (data.length - 1));
    setSel(Math.max(0, Math.min(data.length - 1, i)));
  };

  const cur = data[shown];
  const curPt = pts[shown];
  const tip = cur ? (hide ? `${currency} ••••••` : formatMoney(cur.value, currency)) : '';
  const tipW = tip.length * 7.2 + 20;
  const tipX = curPt ? Math.max(AXIS_W, Math.min(w - tipW, curPt[0] - tipW / 2)) : 0;
  const tipY = curPt ? Math.max(2, curPt[1] - 40) : 0;

  return (
    <View style={{ gap: space[2] }}>
      <View
        onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${label}. ${data.map((d) => `${d.full ?? d.label}: ${formatMoney(d.value, currency)}`).join(', ')}`}
        // Web: follow the pointer (no animation; the readout simply moves).
        {...({ onPointerMove: (e: { nativeEvent: { offsetX?: number; locationX?: number } }) => pick(e.nativeEvent.offsetX ?? e.nativeEvent.locationX ?? 0) } as object)}>
        <Pressable onPressIn={(e: GestureResponderEvent) => pick(e.nativeEvent.locationX)} style={{ height }}>
          {w > 0 ? (
            <Svg width={w} height={height}>
              {ticks.map((tv) => (
                <G key={tv}>
                  <Line x1={AXIS_W + 8} x2={w} y1={y(tv)} y2={y(tv)} stroke={colors.grid} strokeWidth={1} />
                  <SvgText x={AXIS_W - 4} y={y(tv) + 4} fontSize={11} fontFamily={fonts.regular} fill={colors.muted} textAnchor="end">
                    {compact(tv)}
                  </SvgText>
                </G>
              ))}
              {data.map((d, i) => (
                <SvgText key={d.key} x={x(i)} y={height - 6} fontSize={11} fontFamily={i === shown ? fonts.semibold : fonts.regular} fill={i === shown ? colors.ink : colors.muted} fontWeight={i === shown ? '600' : '400'} textAnchor="middle">
                  {d.label}
                </SvgText>
              ))}
              <Path d={area} fill={colors.chart1} fillOpacity={0.14} />
              <Path d={line} stroke={colors.primary} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
              {curPt ? <Line x1={curPt[0]} x2={curPt[0]} y1={curPt[1]} y2={TOP + plotH} stroke={colors.primary} strokeOpacity={0.35} strokeWidth={1} strokeDasharray="3 3" /> : null}
              {pts.map(([px, py], i) => (
                <Circle key={i} cx={px} cy={py} r={i === shown ? 6 : 4} fill={i === shown ? colors.surface : colors.primary} stroke={colors.primary} strokeWidth={i === shown ? 3 : 0} />
              ))}
              {curPt ? (
                <G>
                  <Rect x={tipX} y={tipY} width={tipW} height={26} rx={6} fill={colors.ink} />
                  <SvgText x={tipX + tipW / 2} y={tipY + 17} fontSize={12} fontFamily={fonts.semibold} fontWeight="600" fill={colors.surface} textAnchor="middle">
                    {tip}
                  </SvgText>
                </G>
              ) : null}
            </Svg>
          ) : null}
        </Pressable>
      </View>
      {cur ? (
        <AppText variant="meta" color="muted" accessibilityLiveRegion="polite">
          {`${cur.full ?? cur.label} · ${t('dashboard.paymentsCount', { count: cur.count })}`}
        </AppText>
      ) : null}
    </View>
  );
}
