import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Banner, Button, Card, Chip, DetailRow, Divider, ErrorState, HeroSurface, IconBadge, LoadingRows, MoneyText, Pill, Reveal, Screen, SectionHeader, Sheet, TextField } from '@/components';
import { businessTime, dayLabel } from '@/lib/dates';
import { errorMessage } from '@/lib/errorMessage';
import { compare, formatMoney, parseAmountInput, toAmountString, toDecimal } from '@/lib/money';
import { useTheme } from '@/theme';

import { employeeName, useBranches, useEmployees, useMe, useMerchant, usePermissions } from '../me/hooks';
import { PaymentStatusBadge, SettlementBadge } from '../payments/components';
import { useIdempotencyKey, usePayment, useRefund } from '../payments/hooks';
import { channelLabel, customerLabel, METHOD_ICON, methodLabel } from '../payments/names';
import { canIssueReceipt, shareReceipt } from '../payments/receipt';
import { presentPayment } from '../payments/status';
import { Timeline } from '../payments/Timeline';

const REFUND_REASONS = ['returned', 'overcharged', 'duplicate', 'cancelledOrder'] as const;

export function TransactionDetailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { space } = useTheme();
  const q = usePayment(id);
  const me = useMe();
  const merchant = useMerchant();
  const branches = useBranches();
  const perms = usePermissions();
  const employees = useEmployees(perms.can('MANAGE_TEAM'));
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [reasonKey, setReasonKey] = useState<(typeof REFUND_REASONS)[number] | 'other'>('returned');
  const [reasonText, setReasonText] = useState('');
  const [touched, setTouched] = useState(false);
  const [receiptErr, setReceiptErr] = useState<string | null>(null);
  const refund = useRefund(id ?? '');
  const p = q.data;

  const remaining = p ? toDecimal(p.amount).minus(p.refundedAmount).minus(p.refunds.filter((r) => r.status === 'REQUESTED' || r.status === 'PROCESSING').reduce((a, r) => a.plus(r.amount), toDecimal('0'))) : toDecimal('0');
  const parsed = p ? parseAmountInput(refundAmount, p.currency) : null;
  const amountErr = !parsed || parsed.lte(0) ? t('detail.refundAmountInvalid') : compare(parsed, remaining) > 0 ? t('errors.REFUND_EXCEEDS_AMOUNT') : null;
  const reason = reasonKey === 'other' ? reasonText.trim() : t(`detail.reasons.${reasonKey}`);
  const reasonErr = reason.length < 3 ? t('detail.reasonRequired') : null;
  const req = p && parsed ? { amount: toAmountString(parsed, p.currency), reason } : null;
  const key = useIdempotencyKey(JSON.stringify(req));

  if (!p) {
    return (
      <Screen title={t('detail.title')} back>
        {q.isError ? <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : <LoadingRows rows={6} />}
      </Screen>
    );
  }

  const pres = presentPayment(p);
  const branch = branches.byId.get(p.branchId)?.name ?? '—';
  const cashier = employeeName(employees.byId.get(p.cashierId)) || (p.cashierId === me.data?.employee.id ? employeeName(me.data.employee) : '—');
  const refundable = pres.moneyReceived && perms.can('ISSUE_REFUNDS') && remaining.gt(0);

  const submitRefund = async () => {
    setTouched(true);
    if (!req || amountErr || reasonErr) return;
    const r = await refund.mutateAsync({ req, key }).catch(() => null);
    if (r) {
      setRefundOpen(false);
      setTouched(false);
    }
  };

  const receipt = async () => {
    setReceiptErr(null);
    try {
      await shareReceipt(p, { merchant: merchant.data?.tradingName ?? '', branch, cashier }, t);
    } catch (e) {
      setReceiptErr(errorMessage(e, t));
    }
  };

  return (
    <Screen title={t('detail.title')} back onRefresh={() => void q.refetch()}>
      <Reveal>
        <HeroSurface>
          <View style={{ gap: space[3] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
              <IconBadge icon={METHOD_ICON[p.method]} tone="primary" />
              <View style={{ flex: 1 }}>
                <AppText color="onHero" weight="semibold" numberOfLines={1}>
                  {customerLabel(p, t)}
                </AppText>
                <AppText variant="meta" color="onHeroMuted">
                  {channelLabel(p, t)}
                </AppText>
              </View>
            </View>
            <MoneyText amount={p.amount} currency={p.currency} variant="display" color="onHero" style={pres.key === 'failed' || pres.key === 'cancelled' || pres.key === 'expired' ? { textDecorationLine: 'line-through' } : undefined} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' }}>
              <PaymentStatusBadge payment={p} />
              <SettlementBadge status={p.settlementStatus} />
              {p.sandbox ? <Pill label={t('common.demoData')} tone="pending" icon="flask-outline" /> : null}
            </View>
            <AppText variant="meta" color="onHeroMuted">
              {`${dayLabel(p.createdAt, t)} · ${businessTime(p.createdAt)} · ${p.reference}`}
            </AppText>
          </View>
        </HeroSurface>
      </Reveal>

      {pres.key === 'checking' ? <Banner tone="checking" title={t('detail.checkingTitle')} body={t('detail.checkingBody')} action={<Button label={t('detail.openLive')} compact variant="secondary" block={false} onPress={() => router.push(`/payment/${p.id}`)} />} /> : null}
      {!pres.terminal && pres.key !== 'checking' ? <Banner tone="pending" body={t('detail.inProgress')} action={<Button label={t('detail.openLive')} compact variant="secondary" block={false} onPress={() => router.push(`/payment/${p.id}`)} />} /> : null}
      {p.failureReason ? <Banner tone="danger" title={t('detail.failedTitle')} body={p.failureReason} /> : null}

      <Reveal index={1}>
        <Card style={{ gap: space[1] }}>
          <DetailRow label={t('detail.amount')} value={formatMoney(p.amount, p.currency)} />
          <DetailRow label={t('detail.fee')} value={p.fee ? formatMoney(p.fee, p.currency) : t('detail.feePending')} />
          {p.refundedAmount !== '0' ? <DetailRow label={t('detail.refunded')} value={`− ${formatMoney(p.refundedAmount, p.currency)}`} /> : null}
          <Divider />
          <DetailRow label={t('detail.net')} value={p.net ? formatMoney(toDecimal(p.net).minus(p.refundedAmount), p.currency) : t('detail.feePending')} emphasis />
        </Card>
      </Reveal>

      <Reveal index={2}>
        <Card style={{ gap: space[1] }}>
          <DetailRow label={t('detail.method')} value={methodLabel(p.method, t)} />
          {p.provider ? <DetailRow label={t('detail.provider')} value={p.provider.name} /> : null}
          {p.providerReference ? <DetailRow label={t('detail.providerRef')} value={p.providerReference} /> : null}
          {p.acquirerReference ? <DetailRow label={t('detail.authCode')} value={p.acquirerReference} /> : null}
          <DetailRow label={t('detail.verification')} value={p.verification.verified && p.verification.source ? t(`live.verified.${p.verification.source}`) : t('detail.notVerified')} />
          <DetailRow label={t('detail.branch')} value={branch} />
          <DetailRow label={t('detail.cashier')} value={cashier} />
          {p.description ? <DetailRow label={t('detail.note')} value={p.description} /> : null}
          {p.linkId ? (
            <DetailRow label={t('detail.link')}>
              <Button label={t('detail.viewLink')} compact variant="ghost" block={false} onPress={() => router.push(`/links/${p.linkId}`)} />
            </DetailRow>
          ) : null}
        </Card>
      </Reveal>

      {p.refunds.length > 0 ? (
        <>
          <SectionHeader title={t('detail.refunds')} />
          <Card style={{ gap: space[3] }}>
            {p.refunds.map((r) => (
              <View key={r.id} style={{ flexDirection: 'row', gap: space[3], alignItems: 'center' }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText weight="semibold">{formatMoney(r.amount, r.currency)}</AppText>
                  <AppText variant="meta" color="muted">
                    {`${r.reason} · ${dayLabel(r.createdAt, t)} ${businessTime(r.createdAt)}`}
                  </AppText>
                </View>
                <Pill label={t(`detail.refundStatus.${r.status}`)} tone={r.status === 'COMPLETED' ? 'success' : r.status === 'FAILED' ? 'danger' : 'pending'} />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionHeader title={t('detail.timeline')} />
      <Card>
        <Timeline entries={p.timeline} />
      </Card>

      <View style={{ gap: space[3] }}>
        {canIssueReceipt(p) ? <Button label={t('detail.receipt')} icon="document-text-outline" variant="secondary" onPress={() => void receipt()} /> : null}
        {refundable ? (
          <Button
            label={t('detail.refund')}
            icon="return-down-back-outline"
            variant="secondary"
            onPress={() => {
              setRefundAmount(toAmountString(remaining, p.currency).split('.')[0] ?? '');
              setRefundOpen(true);
            }}
          />
        ) : null}
        {receiptErr ? <Banner tone="danger" body={receiptErr} /> : null}
      </View>

      <Sheet
        visible={refundOpen}
        title={t('detail.refundTitle')}
        onClose={() => setRefundOpen(false)}
        closeLabel={t('common.close')}
        footer={<Button label={t('detail.refundConfirm', { amount: parsed ? formatMoney(parsed, p.currency) : '' })} variant="danger" loading={refund.isPending} onPress={() => void submitRefund()} />}>
        <View style={{ gap: space[4] }}>
          <AppText color="muted">{t('detail.refundBody', { remaining: formatMoney(remaining, p.currency) })}</AppText>
          <TextField label={t('detail.refundAmount')} prefix={<AppText color="muted">{p.currency}</AppText>} keyboardType="number-pad" value={refundAmount} onChangeText={setRefundAmount} error={touched ? amountErr : null} />
          <View style={{ gap: space[2] }}>
            <AppText weight="semibold">{t('detail.reason')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              {[...REFUND_REASONS, 'other' as const].map((r) => (
                <Chip key={r} label={t(`detail.reasons.${r}`)} selected={reasonKey === r} onPress={() => setReasonKey(r)} />
              ))}
            </View>
          </View>
          {reasonKey === 'other' ? <TextField label={t('detail.reasonOther')} value={reasonText} onChangeText={setReasonText} maxLength={200} error={touched ? reasonErr : null} /> : null}
          <Banner tone="info" body={t('detail.refundNote')} />
          {refund.isError ? <Banner tone="danger" body={errorMessage(refund.error, t, 'money')} /> : null}
        </View>
      </Sheet>
    </Screen>
  );
}
