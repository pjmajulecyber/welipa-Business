import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Button, Card, DetailRow, EmptyState, ErrorState, LoadingRows, Pill, Screen } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { formatMoney } from '@/lib/money';
import { useTheme } from '@/theme';

import { receiptDate, receiptTime } from '../receipt/model';
import { useDemoTransaction } from '../tapdemo/store';
import { usePayment } from './hooks';
import { channelLabel } from './names';
import { SuccessMark } from './PaymentSuccess';
import { canIssueReceipt } from './receipt';

type Confirmed = { amount: string; currency: string; reference: string; method: string; at: string; demo: boolean; receipt: string; again: string };

function Confirmation({ c }: { c: Confirmed }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const money = formatMoney(c.amount, c.currency);
  return (
    <Screen
      header={<View style={{ minHeight: 8 }} />}
      footer={
        <>
          <Button label={t('success.viewReceipt')} icon="receipt-outline" onPress={() => router.push(c.receipt)} />
          <Button label={t('tapDemo.toDashboard')} variant="secondary" icon="home-outline" onPress={() => router.replace('/')} />
          <Button label={c.demo ? t('tapDemo.newDemo') : t('live.newPayment')} variant="ghost" onPress={() => router.replace(c.again)} />
        </>
      }>
      <View style={{ alignItems: 'center', gap: space[4], paddingTop: space[6] }}>
        <SuccessMark label={t('success.a11y', { amount: money })} size={112} />
        {c.demo ? (
          <View style={{ alignItems: 'center' }} testID="demo-mode-label">
            <Pill label={t('tapDemo.badge')} tone="pending" icon="flask-outline" />
          </View>
        ) : null}
        <AppText variant="display" align="center" accessibilityRole="header" accessibilityLiveRegion="polite" style={{ fontSize: 34, lineHeight: 42 }}>
          {t('success.title')}
        </AppText>
        <View style={{ alignItems: 'center', gap: space[1] }}>
          <AppText color="muted" align="center">
            {t('success.amount')}
          </AppText>
          <AppText variant="display" tabular align="center" color="success" style={{ fontSize: 44, lineHeight: 54 }}>
            {money}
          </AppText>
        </View>
      </View>
      <Card style={{ gap: space[1] }}>
        <DetailRow label={t('success.reference')} value={c.reference} />
        <DetailRow label={t('success.method')} value={c.method} />
        <DetailRow label={t('success.dateTime')} value={`${receiptDate(c.at)} · ${receiptTime(c.at)}`} />
        <DetailRow label={t('success.status')} value={c.demo ? t('success.statusDemo') : t('success.statusVerified')} />
      </Card>
      {c.demo ? (
        <AppText variant="meta" color="muted" align="center">
          {t('tapDemo.historyBody')}
        </AppText>
      ) : null}
    </Screen>
  );
}

function NotConfirmed() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Screen title={t('success.title')} back={() => router.replace('/')}>
      <EmptyState icon="time-outline" title={t('success.notConfirmed')} body={t('success.notConfirmedBody')} action={{ label: t('tapDemo.toDashboard'), onPress: () => router.replace('/') }} />
    </Screen>
  );
}

/** Real payment: only once the backend has verified it as SUCCESSFUL; otherwise back to the live status. */
function RealSuccess({ id }: { id: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const q = usePayment(id);
  const p = q.data;
  const confirmed = !!p && canIssueReceipt(p);
  useEffect(() => {
    if (p && !confirmed) router.replace(`/payment/${p.id}`);
  }, [p, confirmed, router]);
  if (!p || !confirmed) {
    return <Screen title={t('success.title')}>{q.isError ? <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : <LoadingRows rows={3} />}</Screen>;
  }
  return (
    <Confirmation
      c={{
        amount: p.amount,
        currency: p.currency,
        reference: p.reference,
        method: channelLabel(p, t),
        at: p.verification.verifiedAt ?? p.updatedAt,
        demo: p.sandbox,
        receipt: `/receipt/${p.id}`,
        again: '/accept',
      }}
    />
  );
}

/** Demo result: only an approved demo; always labelled DEMO. */
function DemoSuccess({ id }: { id: string }) {
  const { t } = useTranslation();
  const d = useDemoTransaction(id);
  if (!d || d.status !== 'APPROVED') return <NotConfirmed />;
  return (
    <Confirmation
      c={{ amount: d.amount, currency: d.currency, reference: d.reference, method: t('tapDemo.method'), at: d.createdAt, demo: true, receipt: `/tap-demo/receipt/${d.id}`, again: '/accept/card' }}
    />
  );
}

/**
 * Dedicated Payment Successful page. Reached only after a confirmed outcome: a verified real
 * payment, or an approved Tap to Pay demo. The receipt is a separate screen ("View receipt").
 */
export function PaymentSuccessScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return id.startsWith('demo_') ? <DemoSuccess id={id} /> : <RealSuccess id={id} />;
}
