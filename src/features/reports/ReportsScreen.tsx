import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Report } from '@/api/schemas';
import { AppText, Banner, Button, Card, ColumnChart, ErrorState, Grid, HeroSurface, LoadingRows, MoneyText, Pill, RankBars, Reveal, Screen, Section, Segmented, ShareBar, StatTile } from '@/components';
import { addDays, businessDayKey, formatDayKey } from '@/lib/dates';
import { documentHtml, shareCsv, sharePdf, toCsv } from '@/lib/documents';
import { errorMessage } from '@/lib/errorMessage';
import { formatMoney, sum, toDecimal } from '@/lib/money';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

import { useReport } from '../business/hooks';
import { BranchScopePicker } from '../business/shared';
import { useMarket, useMerchant, usePermissions } from '../me/hooks';
import { methodLabel } from '../payments/names';

const RANGES = { '7d': 7, '30d': 30, '90d': 90 } as const;
type Range = keyof typeof RANGES;

/** Over 31 days, the chart shows weeks so each column stays readable. */
function chartSeries(r: Report, dayLabel: (k: string) => string) {
  if (r.series.length <= 31) return r.series.map((d) => ({ key: d.date, label: dayLabel(d.date), value: d.gross, count: d.count }));
  const out: { key: string; label: string; value: string; count: number }[] = [];
  for (let i = 0; i < r.series.length; i += 7) {
    const chunk = r.series.slice(i, i + 7);
    const first = chunk[0];
    if (!first) continue;
    out.push({ key: first.date, label: dayLabel(first.date), value: sum(chunk.map((c) => c.gross)).toFixed(), count: chunk.reduce((a, c) => a + c.count, 0) });
  }
  return out;
}

export function ReportsScreen() {
  const { t } = useTranslation();
  const { space, layout } = useTheme();
  const market = useMarket();
  const merchant = useMerchant();
  const perms = usePermissions();
  const [range, setRange] = useState<Range>('30d');
  const [branchId, setBranchId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const now = useNow(60_000);
  const to = businessDayKey(now, market.utcOffsetMinutes);
  const query = useMemo(() => ({ from: addDays(to, -(RANGES[range] - 1)), to, branchId: branchId ?? undefined }), [to, range, branchId]);
  const q = useReport(query);
  const r = q.data;

  const change = r && toDecimal(r.previous.gross).gt(0) ? toDecimal(r.totals.gross).minus(r.previous.gross).div(r.previous.gross).times(100).toDecimalPlaces(1) : null;
  const totalsRows = (x: Report): [string, string][] => [
    [t('reports.gross'), formatMoney(x.totals.gross, x.currency)],
    [t('reports.fees'), `− ${formatMoney(x.totals.fees, x.currency)}`],
    [t('reports.refunds'), `− ${formatMoney(x.totals.refunds, x.currency)}`],
    [t('reports.net'), formatMoney(x.totals.net, x.currency)],
    [t('reports.count'), String(x.totals.count)],
    [t('reports.average'), formatMoney(x.totals.average, x.currency)],
  ];
  const breakdown = (rows: Report['byBranch'], cur: string, label?: (k: string) => string) => rows.map((b) => [label ? label(b.key) : b.label, `${formatMoney(b.gross, cur)} (${b.count})`] as [string, string]);

  const exportCsv = async () => {
    if (!r) return;
    setErr(null);
    try {
      const rows: (string | number)[][] = [
        ...r.series.map((d) => ['day', d.date, d.gross, d.count]),
        ...r.byBranch.map((b) => ['branch', b.label, b.gross, b.count]),
        ...r.byCashier.map((b) => ['cashier', b.label, b.gross, b.count]),
        ...r.byMethod.map((b) => ['method', methodLabel(b.key, t), b.gross, b.count]),
        ...r.byProvider.map((b) => ['provider', b.label, b.gross, b.count]),
        ['total_gross', '', r.totals.gross, r.totals.count],
        ['total_fees', '', r.totals.fees, ''],
        ['total_refunds', '', r.totals.refunds, r.refunds.count],
        ['total_net', '', r.totals.net, ''],
      ];
      await shareCsv(toCsv(['dimension', 'name', `gross_${r.currency}`, 'count'], rows), `welipa-sales-${r.from}-to-${r.to}.csv`);
    } catch (e) {
      setErr(errorMessage(e, t));
    }
  };
  const exportPdf = async () => {
    if (!r) return;
    setErr(null);
    try {
      const html = documentHtml({
        title: merchant.data?.tradingName ?? '',
        subtitle: t('reports.pdfTitle', { from: formatDayKey(r.from, t), to: formatDayKey(r.to, t) }),
        sections: [
          { heading: t('reports.summary'), rows: totalsRows(r) },
          { heading: t('reports.byBranch'), rows: breakdown(r.byBranch, r.currency) },
          { heading: t('reports.byMethod'), rows: breakdown(r.byMethod, r.currency, (k) => methodLabel(k, t)) },
          { heading: t('reports.byProvider'), rows: breakdown(r.byProvider, r.currency) },
          { heading: t('reports.byCashier'), rows: breakdown(r.byCashier, r.currency) },
        ],
        footer: t('reports.pdfFooter'),
        demoLabel: t('receipt.demo'),
      });
      await sharePdf(html, `sales-${r.from}-${r.to}`);
    } catch (e) {
      setErr(errorMessage(e, t));
    }
  };

  return (
    <Screen title={t('reports.title')} back width="wide" onRefresh={() => void q.refetch()}>
      <Segmented label={t('reports.range')} value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map((k) => ({ value: k, label: t(`reports.ranges.${k}`) }))} />
      <BranchScopePicker value={branchId} onChange={setBranchId} allowAll={perms.can('VIEW_ALL_TRANSACTIONS')} />
      {q.isPending ? (
        <LoadingRows rows={5} />
      ) : q.isError || !r ? (
        <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
      ) : (
        <View style={{ gap: layout.sectionGap, opacity: q.isPlaceholderData ? 0.6 : 1 }}>
          <Reveal>
            <HeroSurface>
              <View style={{ gap: space[2] }}>
                <AppText variant="meta" color="onHeroMuted">
                  {t('reports.grossRange', { from: formatDayKey(r.from, t), to: formatDayKey(r.to, t) })}
                </AppText>
                <MoneyText amount={r.totals.gross} currency={r.currency} variant="display" color="onHero" />
                <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap', alignItems: 'center' }}>
                  {change ? <Pill label={t('reports.vsPrevious', { pct: `${change.gt(0) ? '+' : ''}${change.toFixed(1)}` })} tone={change.gte(0) ? 'success' : 'pending'} icon={change.gte(0) ? 'trending-up' : 'trending-down'} /> : null}
                  <AppText variant="meta" color="onHeroMuted">
                    {t('reports.txAvg', { count: r.totals.count, avg: formatMoney(r.totals.average, r.currency) })}
                  </AppText>
                </View>
              </View>
            </HeroSurface>
          </Reveal>
          <Reveal index={1}>
            <Grid minItemWidth={180} maxColumns={3}>
              <StatTile icon="wallet-outline" tone="success" label={t('reports.net')} value={<MoneyText amount={r.totals.net} currency={r.currency} variant="subheading" />} caption={t('reports.netCaption')} />
              <StatTile icon="pricetag-outline" tone="neutral" label={t('reports.fees')} value={<MoneyText amount={r.totals.fees} currency={r.currency} variant="subheading" />} />
              <StatTile icon="return-down-back-outline" tone="pending" label={t('reports.refunds')} value={<MoneyText amount={r.refunds.amount} currency={r.currency} variant="subheading" />} caption={t('reports.refundCount', { count: r.refunds.count })} />
            </Grid>
          </Reveal>
          <Section title={r.series.length > 31 ? t('reports.weekly') : t('reports.daily')}>
            <Card>
              <ColumnChart label={t('reports.chartA11y')} currency={r.currency} data={chartSeries(r, (k) => formatDayKey(k, t))} highlightLast={false} />
            </Card>
          </Section>
          <Grid minItemWidth={400} maxColumns={2} gap={layout.sectionGap}>
            {r.byMethod.length ? (
              <Section key="reports.byMethod" title={t('reports.byMethod')}>
                <Card style={{ flexGrow: 1 }}>
                  <ShareBar label={t('reports.byMethod')} currency={r.currency} items={r.byMethod.map((b) => ({ key: b.key, label: methodLabel(b.key, t), value: b.gross, count: b.count }))} />
                </Card>
              </Section>
            ) : null}
            {!branchId && r.byBranch.length > 1 ? (
              <Section key="reports.byBranch" title={t('reports.byBranch')}>
                <Card style={{ flexGrow: 1 }}>
                  <RankBars label={t('reports.byBranch')} currency={r.currency} items={r.byBranch.map((b) => ({ key: b.key, label: b.label, value: b.gross, count: b.count }))} />
                </Card>
              </Section>
            ) : null}
            {r.byCashier.length ? (
              <Section key="reports.byCashier" title={t('reports.byCashier')}>
                <Card style={{ flexGrow: 1 }}>
                  <RankBars label={t('reports.byCashier')} currency={r.currency} items={r.byCashier.map((b) => ({ key: b.key, label: b.label, value: b.gross, count: b.count }))} />
                </Card>
              </Section>
            ) : null}
            {r.byProvider.length ? (
              <Section key="reports.byProvider" title={t('reports.byProvider')}>
                <Card style={{ flexGrow: 1 }}>
                  <RankBars label={t('reports.byProvider')} currency={r.currency} items={r.byProvider.map((b) => ({ key: b.key, label: b.label, value: b.gross, count: b.count }))} />
                </Card>
              </Section>
            ) : null}
          </Grid>
          <AppText variant="meta" color="muted">
            {t('reports.basis')}
          </AppText>
          <Grid minItemWidth={200} maxColumns={2}>
            <Button key="csv" label={t('reports.csv')} icon="grid-outline" variant="secondary" onPress={() => void exportCsv()} />
            <Button key="pdf" label={t('reports.pdf')} icon="document-text-outline" variant="secondary" onPress={() => void exportPdf()} />
          </Grid>
          {err ? <Banner tone="danger" body={err} /> : null}
        </View>
      )}
    </Screen>
  );
}
