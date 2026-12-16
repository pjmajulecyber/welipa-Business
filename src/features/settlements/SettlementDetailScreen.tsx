import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Banner, Button, Card, DetailRow, Divider, ErrorState, HeroSurface, LoadingRows, MoneyText, Reveal, Screen, SectionHeader, ShareBar } from '@/components';
import { formatDate } from '@/lib/dates';
import { documentHtml, sharePdf } from '@/lib/documents';
import { errorMessage } from '@/lib/errorMessage';
import { formatMoney } from '@/lib/money';
import { useTheme } from '@/theme';

import { useSettlement } from '../business/hooks';
import { useMerchant } from '../me/hooks';
import { methodLabel } from '../payments/names';
import { SettlementStatusPill } from './shared';

export function SettlementDetailScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { space } = useTheme();
  const q = useSettlement(id);
  const merchant = useMerchant();
  const [err, setErr] = useState<string | null>(null);
  const s = q.data;
  if (!s) {
    return (
      <Screen title={t('settlements.detail')} back>
        {q.isError ? <ErrorState onRetry={() => void q.refetch()} /> : <LoadingRows rows={5} />}
      </Screen>
    );
  }
  const m = (v: string) => formatMoney(v, s.currency);
  const settled = s.status === 'SETTLED';

  const statement = async () => {
    setErr(null);
    try {
      const html = documentHtml({
        title: merchant.data?.tradingName ?? '',
        subtitle: t('settlements.statementTitle', { date: formatDate(new Date(s.periodStart), t) }),
        sections: [
          {
            heading: t('settlements.breakdown'),
            rows: [
              [t('settlements.gross'), m(s.gross)],
              [t('settlements.fees'), `− ${m(s.fees)}`],
              [t('settlements.refunds'), `− ${m(s.refunds)}`],
              [t('settlements.reversals'), `− ${m(s.reversals)}`],
              [t('settlements.net'), m(s.net)],
            ],
          },
          {
            heading: t('settlements.payout'),
            rows: [
              [t('settlements.statusLabel'), t(`settlements.status.${s.status}`)],
              [t('settlements.destination'), `${s.destination.institution} ${s.destination.accountMasked}`],
              [settled ? t('settlements.settledAt') : t('settlements.expectedAt'), formatDate(new Date(s.settledAt ?? s.expectedAt), t)],
              [t('settlements.reference'), s.reference],
              ...(s.providerReference ? ([[t('settlements.bankRef'), s.providerReference]] as [string, string][]) : []),
            ],
          },
          { heading: t('settlements.byMethod'), rows: s.byMethod.map((b) => [methodLabel(b.key, t), `${m(b.gross)} (${b.count})`] as [string, string]) },
        ],
        footer: settled ? t('settlements.statementFooter') : t('settlements.statementFooterPending'),
        demoLabel: t('receipt.demo'),
      });
      await sharePdf(html, s.reference);
    } catch (e) {
      setErr(errorMessage(e, t));
    }
  };

  return (
    <Screen title={t('settlements.detail')} back footer={<Button label={t('settlements.statement')} icon="document-text-outline" variant="secondary" onPress={() => void statement()} />}>
      <Reveal>
        <HeroSurface>
          <View style={{ gap: space[2] }}>
            <AppText variant="meta" color="onHeroMuted">
              {t('settlements.forDay', { date: formatDate(new Date(s.periodStart), t) })}
            </AppText>
            <MoneyText amount={s.net} currency={s.currency} variant="display" color="onHero" />
            <SettlementStatusPill status={s.status} />
          </View>
        </HeroSurface>
      </Reveal>
      {!settled ? <Banner tone={s.status === 'FAILED' ? 'danger' : 'pending'} body={s.note ?? t(`settlements.explain.${s.status}`)} /> : null}
      <SectionHeader title={t('settlements.breakdown')} />
      <Card style={{ gap: space[1] }}>
        <DetailRow label={t('settlements.gross')} value={m(s.gross)} />
        <DetailRow label={t('settlements.fees')} value={`− ${m(s.fees)}`} />
        <DetailRow label={t('settlements.refunds')} value={`− ${m(s.refunds)}`} />
        <DetailRow label={t('settlements.reversals')} value={`− ${m(s.reversals)}`} />
        <Divider />
        <DetailRow label={t('settlements.net')} value={m(s.net)} emphasis />
      </Card>
      {s.byMethod.length > 0 ? (
        <Card style={{ gap: space[3] }}>
          <SectionHeader title={t('settlements.byMethod')} />
          <ShareBar label={t('settlements.byMethod')} currency={s.currency} items={s.byMethod.map((b) => ({ key: b.key, label: methodLabel(b.key, t), value: b.gross, count: b.count }))} />
        </Card>
      ) : null}
      <SectionHeader title={t('settlements.payout')} />
      <Card style={{ gap: space[1] }}>
        <DetailRow label={t('settlements.destination')} value={`${s.destination.institution} ${s.destination.accountMasked}`} />
        <DetailRow label={settled ? t('settlements.settledAt') : t('settlements.expectedAt')} value={formatDate(new Date(s.settledAt ?? s.expectedAt), t)} />
        <DetailRow label={t('settlements.reference')} value={s.reference} />
        {s.providerReference ? <DetailRow label={t('settlements.bankRef')} value={s.providerReference} /> : null}
        <DetailRow label={t('settlements.paymentCount')} value={String(s.paymentCount)} />
      </Card>
      {err ? <Banner tone="danger" body={err} /> : null}
    </Screen>
  );
}
