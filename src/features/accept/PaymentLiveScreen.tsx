import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Banner, Button, Card, DetailRow, ErrorState, LoadingRows, Pill, QrCode, Reveal, Screen, SectionHeader } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { formatMoney } from '@/lib/money';
import { useNow } from '@/lib/useNow';
import { noBreak } from '@/lib/text';
import { useTheme } from '@/theme';

import { useBranches } from '../me/hooks';
import { useCancelPayment, usePayment, useRequery } from '../payments/hooks';
import { channelLabel, customerLabel, methodLabel } from '../payments/names';
import { PaymentSuccess } from '../payments/PaymentSuccess';
import { canIssueReceipt } from '../payments/receipt';
import { presentPayment } from '../payments/status';
import { Timeline } from '../payments/Timeline';
import { receiptDate, receiptTime } from '../receipt/model';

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
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = usePayment(id);
  const branches = useBranches();
  const requery = useRequery();
  const cancel = useCancelPayment();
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
  // Paid means verified: the success confirmation only ever appears for a verified SUCCESSFUL payment.
  const paid = pres.moneyReceived && canIssueReceipt(p);
  const done = () => router.replace('/');
  const again = () => router.replace({ pathname: '/accept', params: { amount: p.amount.split('.')[0] } });

  const heading = paid ? t('live.paid') : pres.key === 'checking' ? t('live.checking') : waiting ? t(`live.waiting.${p.method}`) : t(`live.end.${pres.key}` as 'live.end.failed');

  const footer = paid ? (
    <>
      <Button label={t('live.newPayment')} icon="add" onPress={() => router.replace('/accept')} />
      <Button variant="secondary" label={t('tapDemo.toDashboard')} onPress={done} />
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
      {paid ? (
        <PaymentSuccess
          amount={p.amount}
          currency={p.currency}
          reference={p.reference}
          method={channelLabel(p, t)}
          when={`${receiptDate(p.verification.verifiedAt ?? p.updatedAt)} · ${receiptTime(p.verification.verifiedAt ?? p.updatedAt)}`}
          demo={p.sandbox}
          onReceipt={() => router.push(`/receipt/${p.id}`)}
        />
      ) : (
        <View style={{ alignItems: 'center', gap: space[3], paddingTop: space[2] }}>
          <AppText variant="display" tabular style={{ fontSize: 40, lineHeight: 50 }}>
            {formatMoney(p.amount, p.currency)}
          </AppText>
          <AppText variant="heading" align="center" accessibilityLiveRegion="polite">
            {heading}
          </AppText>
        </View>
      )}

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
      {requery.isError ? <Banner tone="danger" body={errorMessage(requery.error, t)} /> : null}

      {paid ? null : (
      <Card>
        <DetailRow label={t('detail.method')} value={channelLabel(p, t)} />
        {paid || p.customer.phoneMasked ? <DetailRow label={t('detail.customer')} value={customerLabel(p, t)} /> : null}
        <DetailRow label={t('detail.reference')} value={p.reference} />
        {p.providerReference ? <DetailRow label={t('detail.providerRef')} value={p.providerReference} /> : null}
        {p.acquirerReference ? <DetailRow label={t('detail.authCode')} value={p.acquirerReference} /> : null}
        <DetailRow label={t('detail.branch')} value={branches.byId.get(p.branchId)?.name ?? '—'} />
        {p.description ? <DetailRow label={t('detail.note')} value={p.description} /> : null}
      </Card>
      )}

      <SectionHeader title={t('detail.lifecycle')} />
      <Card>
        <Timeline entries={p.timeline} />
      </Card>
      {paid ? null : (
        <AppText variant="meta" color="muted" align="center">
          {t('live.footnote')}
        </AppText>
      )}
    </Screen>
  );
}
