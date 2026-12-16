import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AmountPad, AppText, Banner, Button, Card, DetailRow, Icon, Pill, Screen } from '@/components';
import { formatMoney } from '@/lib/money';
import { useTheme } from '@/theme';

import { ContactlessIllustration } from '../accept/ContactlessIllustration';
import { employeeName, useActiveBranch, useMe, useMerchant } from '../me/hooks';
import { PaymentSuccess } from '../payments/PaymentSuccess';
import { receiptDate, receiptTime } from '../receipt/model';
import { checkDemoAmount, DEMO_CURRENCY, DEMO_MAX, DEMO_MIN, DEMO_PROCESSING_MS, makeDemoTransaction, type DemoStatus } from './engine';
import { useDemoTransaction, useTapDemo } from './store';

type Phase = 'amount' | 'waiting' | 'processing' | 'result';

function DemoLabel() {
  const { t } = useTranslation();
  return (
    <View style={{ alignItems: 'center' }} testID="demo-mode-label">
      <Pill label={t('tapDemo.badge')} tone="pending" icon="flask-outline" />
    </View>
  );
}

/**
 * Tap to Pay DEMO. Walks the cashier through the real steps with a simulated card. Never reads a
 * card, never calls the payment API, and keeps its results apart from real payments.
 */
export function TapDemoScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const params = useLocalSearchParams<{ amount?: string }>();
  const prefill = params.amount && /^\d+(\.\d+)?$/.test(params.amount) ? (params.amount.split('.')[0] ?? '').replace(/^0+/, '') : '';
  const [digits, setDigits] = useState(prefill);
  const [phase, setPhase] = useState<Phase>('amount');
  const [touched, setTouched] = useState(false);
  const [resultId, setResultId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const add = useTapDemo((s) => s.add);
  const result = useDemoTransaction(resultId ?? undefined);
  const merchant = useMerchant();
  const me = useMe();
  const active = useActiveBranch();

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const check = checkDemoAmount(digits);
  const amount = check.ok ? check.amount : digits || '0';
  const amountError = !touched || check.ok ? null : check.reason === 'max' ? t('tapDemo.max', { amount: formatMoney(DEMO_MAX, DEMO_CURRENCY) }) : t('tapDemo.min', { amount: formatMoney(DEMO_MIN, DEMO_CURRENCY) });

  const startDemo = () => {
    setTouched(true);
    if (!check.ok) return;
    setResultId(null);
    setPhase('waiting');
  };

  const simulate = (status: DemoStatus) => {
    if (!check.ok) return;
    setPhase('processing');
    timer.current = setTimeout(() => {
      const b = active.branch;
      const tx = makeDemoTransaction(check.amount, status, {
        merchantName: merchant.data?.tradingName ?? null,
        branchName: b?.name ?? null,
        location: b ? [b.address, b.city].filter(Boolean).join(', ') : (merchant.data?.city ?? null),
        phone: b?.phone ?? merchant.data?.contactPhone ?? null,
        cashierName: me.data ? employeeName(me.data.employee) || null : null,
      });
      add(tx);
      setResultId(tx.id);
      setPhase('result');
    }, DEMO_PROCESSING_MS);
  };

  const toDashboard = () => router.replace('/');
  const newDemo = () => {
    setResultId(null);
    setTouched(false);
    setDigits('');
    setPhase('amount');
  };

  const amountBlock = (
    <View style={{ alignItems: 'center', gap: space[1] }}>
      <AppText variant="meta" weight="semibold" color="muted">
        {t('tapDemo.amountLabel')}
      </AppText>
      <AppText variant="display" tabular color={digits ? 'ink' : 'muted'} style={{ fontSize: 40, lineHeight: 50 }} testID="demo-amount">
        {formatMoney(amount, DEMO_CURRENCY)}
      </AppText>
    </View>
  );

  if (phase === 'result' && result?.status === 'APPROVED') {
    return (
      <Screen
        title={t('tapDemo.title')}
        back={toDashboard}
        footer={
          <>
            <Button label={t('tapDemo.newDemo')} icon="add" variant="secondary" onPress={newDemo} />
            <Button label={t('tapDemo.toDashboard')} variant="ghost" onPress={toDashboard} />
          </>
        }>
        <PaymentSuccess amount={result.amount} currency={result.currency} reference={result.reference} method={t('tapDemo.method')} when={`${receiptDate(result.createdAt)} · ${receiptTime(result.createdAt)}`} demo onReceipt={() => router.push(`/tap-demo/receipt/${result.id}`)} />
        <AppText variant="meta" color="muted" align="center">
          {t('tapDemo.historyBody')}
        </AppText>
      </Screen>
    );
  }

  if (phase === 'result' && result?.status === 'DECLINED') {
    return (
      <Screen
        title={t('tapDemo.title')}
        back={toDashboard}
        footer={
          <>
            <Button label={t('tapDemo.retry')} icon="refresh" onPress={() => setPhase('waiting')} />
            <Button label={t('tapDemo.toDashboard')} variant="secondary" onPress={toDashboard} />
          </>
        }>
        <DemoLabel />
        <View style={{ alignItems: 'center', gap: space[3], paddingTop: space[2] }}>
          <Icon name="close-circle" size={72} color="danger" />
          <AppText variant="title" align="center" accessibilityRole="header" accessibilityLiveRegion="polite">
            {t('tapDemo.failedTitle')}
          </AppText>
          <AppText variant="display" tabular style={{ fontSize: 32, lineHeight: 40, textDecorationLine: 'line-through' }} color="muted">
            {formatMoney(result.amount, result.currency)}
          </AppText>
        </View>
        <Banner tone="danger" body={t('tapDemo.failedBody')} />
        <Card style={{ gap: space[1] }}>
          <DetailRow label={t('success.reference')} value={result.reference} />
          <DetailRow label={t('success.method')} value={t('tapDemo.method')} />
          <DetailRow label={t('success.dateTime')} value={`${receiptDate(result.createdAt)} · ${receiptTime(result.createdAt)}`} />
        </Card>
      </Screen>
    );
  }

  if (phase === 'waiting' || phase === 'processing') {
    const waiting = phase === 'waiting';
    return (
      <Screen
        title={t('tapDemo.title')}
        back={waiting ? () => setPhase('amount') : false}
        footer={
          waiting ? (
            <>
              <Button label={t('tapDemo.simulateTap')} icon="card-outline" onPress={() => simulate('APPROVED')} />
              <Button label={t('tapDemo.simulateDecline')} variant="secondary" onPress={() => simulate('DECLINED')} />
              <Button label={t('tapDemo.cancel')} variant="ghost" onPress={() => setPhase('amount')} />
            </>
          ) : (
            <Button label={t('tapDemo.processing')} loading onPress={() => undefined} />
          )
        }>
        <DemoLabel />
        {amountBlock}
        <View style={{ alignItems: 'center', gap: space[4], paddingVertical: space[2] }}>
          <ContactlessIllustration waiting={waiting} />
          <AppText variant="heading" align="center" accessibilityLiveRegion="polite" testID="demo-phase">
            {waiting ? t('tapDemo.waitingTitle') : t('tapDemo.processing')}
          </AppText>
          <AppText color="muted" align="center">
            {waiting ? t('tapDemo.waitingBody') : t('tapDemo.processingBody')}
          </AppText>
        </View>
        <AppText variant="meta" color="muted" align="center">
          {t('tap.noPin')}
        </AppText>
      </Screen>
    );
  }

  return (
    <Screen title={t('tapDemo.title')} back footer={<Button label={t('tapDemo.start')} icon="card-outline" onPress={startDemo} />}>
      <DemoLabel />
      <Banner tone="pending" icon="flask-outline" body={t('tapDemo.intro')} />
      {amountBlock}
      {amountError ? <Banner tone="danger" body={amountError} /> : null}
      <AmountPad value={digits} onChange={setDigits} currency={DEMO_CURRENCY} maxDigits={6} deleteLabel={t('accept.delete')} />
    </Screen>
  );
}
