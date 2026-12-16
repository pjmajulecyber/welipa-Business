import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { ReconException } from '@/api/schemas';
import { AppText, Card, Divider, EmptyState, ErrorState, HeroSurface, IconBadge, ListRow, LoadingRows, MoneyText, Pill, Reveal, Screen, SectionHeader, Segmented, StatTile } from '@/components';
import type { Tone } from '@/components/Tiles';
import { formatRelative } from '@/lib/dates';
import { useTheme } from '@/theme';

import { useReconExceptions, useReconSummary } from '../business/hooks';

export const RECON_TONE: Record<ReconException['status'], Tone> = { OPEN: 'danger', INVESTIGATING: 'pending', RESOLVED: 'success' };

export function ExceptionStatusPill({ status }: { status: ReconException['status'] }) {
  const { t } = useTranslation();
  return <Pill label={t(`recon.status.${status}`)} tone={RECON_TONE[status]} icon={status === 'RESOLVED' ? 'checkmark-circle' : status === 'INVESTIGATING' ? 'search-outline' : 'alert-circle-outline'} />;
}

export function ReconciliationScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const [status, setStatus] = useState<'OPEN' | 'INVESTIGATING' | 'RESOLVED'>('OPEN');
  const summary = useReconSummary();
  const list = useReconExceptions({ status });
  const s = summary.data;
  const rate = s && s.totalRecords > 0 ? Math.floor((s.matched / s.totalRecords) * 1000) / 10 : null;

  return (
    <Screen
      title={t('recon.title')}
      back
      onRefresh={() => {
        void summary.refetch();
        void list.refetch();
      }}>
      {summary.isPending ? (
        <LoadingRows rows={3} />
      ) : summary.isError || !s ? (
        <ErrorState onRetry={() => void summary.refetch()} />
      ) : (
        <>
          <Reveal>
            <HeroSurface>
              <View style={{ gap: space[2] }}>
                <AppText variant="meta" color="onHeroMuted">
                  {t('recon.matchRate', { from: s.from, to: s.to })}
                </AppText>
                <AppText variant="display" color="onHero" tabular>
                  {rate !== null ? `${rate}%` : '—'}
                </AppText>
                <AppText variant="meta" color="onHeroMuted">
                  {t('recon.matchedOf', { matched: s.matched, total: s.totalRecords, when: formatRelative(s.lastRunAt, t) })}
                </AppText>
              </View>
            </HeroSurface>
          </Reveal>
          <Reveal index={1}>
            <View style={{ flexDirection: 'row', gap: space[3] }}>
              <StatTile icon="alert-circle-outline" tone="danger" label={t('recon.status.OPEN')} value={<AppText variant="subheading">{s.open}</AppText>} onPress={() => setStatus('OPEN')} />
              <StatTile icon="search-outline" tone="pending" label={t('recon.status.INVESTIGATING')} value={<AppText variant="subheading">{s.investigating}</AppText>} onPress={() => setStatus('INVESTIGATING')} />
              <StatTile icon="checkmark-circle" tone="success" label={t('recon.status.RESOLVED')} value={<AppText variant="subheading">{s.resolved}</AppText>} onPress={() => setStatus('RESOLVED')} />
            </View>
          </Reveal>
          <SectionHeader title={t('recon.sources')} />
          <Card style={{ gap: space[3] }}>
            {s.sources.map((src) => (
              <View key={src.source + src.name} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
                <IconBadge icon={src.source === 'WELIPA' ? 'server-outline' : src.source === 'SETTLEMENT' ? 'business-outline' : 'cloud-download-outline'} tone="neutral" size={32} />
                <View style={{ flex: 1 }}>
                  <AppText weight="semibold">{src.name}</AppText>
                  <AppText variant="meta" color="muted">
                    {t('recon.sourceLine', { count: src.records, when: formatRelative(src.lastImportAt, t) })}
                  </AppText>
                </View>
              </View>
            ))}
          </Card>
        </>
      )}
      <SectionHeader title={t('recon.exceptions')} />
      <Segmented label={t('recon.filter')} value={status} onChange={setStatus} options={(['OPEN', 'INVESTIGATING', 'RESOLVED'] as const).map((v) => ({ value: v, label: t(`recon.status.${v}`) }))} />
      <Card padded={false}>
        {list.isPending ? (
          <LoadingRows rows={4} />
        ) : list.isError ? (
          <ErrorState onRetry={() => void list.refetch()} />
        ) : (list.data ?? []).length === 0 ? (
          <EmptyState icon="checkmark-done-outline" title={t(`recon.empty.${status}`)} />
        ) : (
          list.data?.map((x, i) => (
            <Reveal key={x.id} index={Math.min(i, 6)}>
              {i > 0 ? <Divider inset={space[4]} /> : null}
              <ListRow
                leading={<IconBadge icon="git-compare-outline" tone={RECON_TONE[x.status]} />}
                title={t(`recon.type.${x.type}`)}
                chevron
                onPress={() => router.push(`/reconciliation/${x.id}`)}
                trailing={x.difference ? <MoneyText amount={x.difference} currency={x.currency} variant="body" weight="bold" signed /> : undefined}
                subtitle={
                  <AppText variant="meta" color="muted" numberOfLines={2}>
                    {`${x.summary} · ${formatRelative(x.detectedAt, t)}`}
                  </AppText>
                }
              />
            </Reveal>
          ))
        )}
      </Card>
    </Screen>
  );
}
