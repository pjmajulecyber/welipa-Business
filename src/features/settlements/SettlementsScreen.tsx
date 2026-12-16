import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Banner, Button, Card, Divider, EmptyState, ErrorState, HeroSurface, IconBadge, ListRow, LoadingRows, MoneyText, Reveal, Screen, SectionHeader, StatTile } from '@/components';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useTheme } from '@/theme';

import { useSettlements, useSettlementSummary } from '../business/hooks';
import { SETTLEMENT_PRESENT, SettlementStatusPill } from './shared';

export function SettlementsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const summary = useSettlementSummary();
  const list = useSettlements();
  const s = summary.data;

  return (
    <Screen
      title={t('settlements.title')}
      back
      onRefresh={() => {
        void summary.refetch();
        void list.refetch();
      }}
      headerRight={<Button label={t('settlements.accounts')} compact variant="ghost" block={false} onPress={() => router.push('/settlements/accounts')} />}>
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
                  {t('settlements.awaiting')}
                </AppText>
                <MoneyText amount={s.unsettled} currency={s.currency} variant="display" color="onHero" />
                <AppText variant="meta" color="onHeroMuted">
                  {s.nextExpectedAt ? t('settlements.nextExpected', { when: formatDate(new Date(s.nextExpectedAt), t) }) : t('settlements.noneScheduled')}
                </AppText>
              </View>
            </HeroSurface>
          </Reveal>
          <Banner tone="info" icon="information-circle-outline" body={t('settlements.notDeposited')} />
          <Reveal index={1}>
            <View style={{ flexDirection: 'row', gap: space[3], flexWrap: 'wrap' }}>
              <StatTile icon="sync-outline" tone="pending" label={t('settlements.inProgress')} value={<MoneyText amount={s.processing} currency={s.currency} variant="subheading" />} caption={t('settlements.inProgressCaption')} />
              <StatTile icon="business-outline" tone="success" label={t('settlements.settled30')} value={<MoneyText amount={s.settledLast30} currency={s.currency} variant="subheading" />} caption={t('settlements.settledCaption')} />
            </View>
          </Reveal>
          {s.onHold !== '0' ? <Banner tone="pending" icon="pause-circle-outline" title={t('settlements.onHoldTitle')} body={t('settlements.onHoldBody', { amount: formatMoney(s.onHold, s.currency) })} /> : null}
        </>
      )}
      <SectionHeader title={t('settlements.history')} />
      <Card padded={false}>
        {list.isPending ? (
          <LoadingRows rows={5} />
        ) : list.isError ? (
          <ErrorState onRetry={() => void list.refetch()} />
        ) : (list.data?.items ?? []).length === 0 ? (
          <EmptyState icon="business-outline" title={t('settlements.empty')} body={t('settlements.emptyBody')} />
        ) : (
          list.data?.items.map((st, i) => (
            <Reveal key={st.id} index={Math.min(i, 6)}>
              {i > 0 ? <Divider inset={space[4]} /> : null}
              <ListRow
                leading={<IconBadge icon={SETTLEMENT_PRESENT[st.status].icon} tone={SETTLEMENT_PRESENT[st.status].tone} />}
                title={formatDate(new Date(st.periodStart), t)}
                onPress={() => router.push(`/settlements/${st.id}`)}
                trailing={<MoneyText amount={st.net} currency={st.currency} variant="body" weight="bold" />}
                subtitle={
                  <View style={{ gap: 6 }}>
                    <AppText variant="meta" color="muted" numberOfLines={1}>
                      {`${t('settlements.payments', { count: st.paymentCount })} · ${st.destination.institution} ${st.destination.accountMasked}`}
                    </AppText>
                    <SettlementStatusPill status={st.status} />
                  </View>
                }
              />
            </Reveal>
          ))
        )}
      </Card>
    </Screen>
  );
}
