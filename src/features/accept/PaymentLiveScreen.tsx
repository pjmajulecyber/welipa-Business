import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { AppText, Banner, Button, Card, DetailRow, ErrorState, Icon, LoadingRows, Pill, QrCode, Reveal, Screen, SectionHeader } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { formatMoney } from '@/lib/money';
import { useNow } from '@/lib/useNow';
import { useReducedMotion } from '@/lib/useReducedMotion';
import { noBreak } from '@/lib/text';
import { useTheme } from '@/theme';

import { employeeName, useBranches, useMe, useMerchant } from '../me/hooks';
import { PaymentStatusBadge } from '../payments/components';
import { useCancelPayment, usePayment, useRequery } from '../payments/hooks';
import { channelLabel, customerLabel, methodLabel } from '../payments/names';
import { canIssueReceipt, shareReceipt } from '../payments/receipt';
import { presentPayment } from '../payments/status';
import { Timeline } from '../payments/Timeline';

function Countdown({ until }: { until: string }) {
  const { t } = useTranslation();
  const now = useNow(1000);
  const left = Math.max(0, Math.floor((Date.parse(until) - now) / 1000));
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, '0');
  return <Pill icon="time-outline" tone={left < 60 ? 'pending' : 'neutral'} label={t('live.expiresIn', { time: `${mm}:${ss}` })} />;
}

/** Follows one payment until the engine reports a verified outcome. Used by every method. */
export function PaymentLiveScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space, colors, radius } = useTheme();
  const reduced = useReducedMotion();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = usePayment(id);
  const me = useMe();
  const merchant = useMerchant();
  const branches = useBranches();
  const requery = useRequery();
  const cancel = useCancelPayment();
  const [shareError, setShareError] = useState<string | null>(null);
  const p = q.data;

  if (!p) {
    return (
      <Screen title={t('live.title')} back={() => router.replace('/')}>
        {q.isError ? <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : <LoadingRows rows={3} />}
      </Screen>
    );
  }

  const pres = presentPayment(p);
  const waiting = !pres.terminal;
  const paid = pres.moneyReceived;
  const done = () => router.replace('/');
  const again = () => router.replace({ pathname: '/accept', params: { amount: p.amount.split('.')[0] } });
  const cashier = me.data?.employee.id === p.cashierId ? employeeName(me.data.employee) : '';

  const heading = paid ? t('live.paid') : pres.key === 'checking' ? t('live.checking') : waiting ? t(`live.waiting.${p.method}`) : t(`live.end.${pres.key}` as 'live.end.failed');

  const footer = paid ? (
    <>
      <Button label={t('live.newPayment')} icon="add" onPress={() => router.replace('/accept')} />
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <View style={{ flex: 1 }}>
          <Button
            variant="secondary"
            icon="share-outline"
            label={t('live.receipt')}
            onPress={async () => {
              setShareError(null);
              try {
                await shareReceipt(p, { merchant: merchant.data?.tradingName ?? '', branch: branches.byId.get(p.branchId)?.name ?? '', cashier: cashier || '—' }, t);
              } catch (e) {
                setShareError(errorMessage(e, t));
              }
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" label={t('common.done')} onPress={done} />
        </View>
      </View>
    </>
  ) : waiting ? (
    <>
      {pres.key === 'checking' ? <Button label={t('live.checkNow')} icon="refresh" loading={requery.isPending} onPress={() => requery.mutate({ id: p.id, arg: undefined })} /> : null}
      {p.method === 'QR' && p.status === 'AWAITING_CONFIRMATION' ? <Button variant="secondary" label={t('live.cancelQr')} loading={cancel.isPending} onPress={() => cancel.mutate({ id: p.id, arg: undefined })} /> : null}
      <Button variant="ghost" label={t('live.leave')} onPress={done} />
    </>
  ) : (
    <>
      <Button label={t('live.tryAgain')} icon="refresh" onPress={again} />
      <Button variant="secondary" label={t('common.done')} onPress={done} />
    </>
  );

  return (
    <Screen title={methodLabel(p.method, t)} back={waiting ? false : () => router.replace('/')} footer={footer} onRefresh={() => void q.refetch()}>
      <View style={{ alignItems: 'center', gap: space[3], paddingTop: space[2] }}>
        {paid ? (
          <Animated.View entering={reduced ? undefined : ZoomIn.springify().damping(14)} style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="checkmark-circle" size={56} color="success" />
          </Animated.View>
        ) : null}
        <AppText variant="display" tabular style={{ fontSize: 40, lineHeight: 50 }}>
          {formatMoney(p.amount, p.currency)}
        </AppText>
        <PaymentStatusBadge payment={p} />
        <AppText variant="heading" align="center" accessibilityLiveRegion="polite">
          {heading}
        </AppText>
      </View>

      {p.method === 'QR' && p.qr && waiting ? (
        <Reveal>
          <Card style={{ alignItems: 'center', gap: space[3], paddingVertical: space[5] }}>
            <View style={{ padding: space[3], borderRadius: radius.surface, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.line }}>
              <QrCode value={p.qr.payload} size={232} label={t('live.qrA11y', { amount: formatMoney(p.amount, p.currency) })} />
            </View>
            <AppText align="center">{t('live.qrScan')}</AppText>
            <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap', justifyContent: 'center' }}>
              {p.expiresAt ? <Countdown until={p.expiresAt} /> : null}
              <Pill icon="pricetag-outline" label={p.reference} />
            </View>
            {p.sandbox ? (
              <AppText variant="meta" color="pending" align="center">
                {t('live.qrDemo')}
              </AppText>
            ) : null}
          </Card>
        </Reveal>
      ) : null}

      {waiting && p.method === 'MOBILE_MONEY' && pres.key !== 'checking' ? (
        <Banner tone="pending" icon="phone-portrait-outline" title={t('live.mmTitle', { phone: p.customer.phoneMasked ?? '', provider: noBreak(p.provider?.name ?? '') })} body={t('live.mmBody')} />
      ) : null}
      {pres.key === 'checking' ? <Banner tone="checking" title={t('live.checkingTitle')} body={t('live.checkingBody')} /> : null}
      {p.failureReason && !paid ? <Banner tone={pres.key === 'failed' ? 'danger' : 'neutral'} title={t('live.whyTitle')} body={p.failureReason} /> : null}
      {paid ? <Banner tone="success" icon="shield-checkmark-outline" title={t('live.verifiedTitle')} body={t(`live.verified.${p.verification.source ?? 'PROVIDER_CALLBACK'}`)} /> : null}
      {shareError ? <Banner tone="danger" body={shareError} /> : null}
      {requery.isError ? <Banner tone="danger" body={errorMessage(requery.error, t)} /> : null}

      <Card>
        <DetailRow label={t('detail.method')} value={channelLabel(p, t)} />
        {paid || p.customer.phoneMasked ? <DetailRow label={t('detail.customer')} value={customerLabel(p, t)} /> : null}
        <DetailRow label={t('detail.reference')} value={p.reference} />
        {p.providerReference ? <DetailRow label={t('detail.providerRef')} value={p.providerReference} /> : null}
        {p.acquirerReference ? <DetailRow label={t('detail.authCode')} value={p.acquirerReference} /> : null}
        <DetailRow label={t('detail.branch')} value={branches.byId.get(p.branchId)?.name ?? '—'} />
        {p.description ? <DetailRow label={t('detail.note')} value={p.description} /> : null}
      </Card>

      <SectionHeader title={t('detail.lifecycle')} />
      <Card>
        <Timeline entries={p.timeline} />
      </Card>
      {paid && canIssueReceipt(p) ? null : (
        <AppText variant="meta" color="muted" align="center">
          {t('live.footnote')}
        </AppText>
      )}
    </Screen>
  );
}
