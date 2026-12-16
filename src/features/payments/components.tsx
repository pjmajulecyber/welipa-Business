import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Payment } from '@/api/schemas';
import { AppText, IconBadge, ListRow, MoneyText, Pill } from '@/components';
import { businessTime, dayLabel } from '@/lib/dates';

import { channelLabel, customerLabel, METHOD_ICON } from './names';
import { presentPayment, presentSettlement } from './status';

/** Status is always icon + words, never colour alone. */
export function PaymentStatusBadge({ payment }: { payment: Pick<Payment, 'status' | 'verification'> }) {
  const { t } = useTranslation();
  const p = presentPayment(payment);
  return <Pill label={t(`pstatus.${p.key}`)} tone={p.tone} icon={p.icon} />;
}

export function SettlementBadge({ status }: { status: Payment['settlementStatus'] }) {
  const { t } = useTranslation();
  const s = presentSettlement(status);
  if (!s) return null;
  return <Pill label={t(`sstatus.${s.key}` as 'sstatus.settled')} tone={s.tone} icon={s.icon} />;
}

/** Transaction list row: who/what, amount, status, branch and cashier. */
export function PaymentRow({ payment, branchName, cashierName, onPress, showDay }: { payment: Payment; branchName?: string; cashierName?: string; onPress: () => void; showDay?: boolean }) {
  const { t } = useTranslation();
  const pres = presentPayment(payment);
  const time = businessTime(payment.createdAt);
  const when = showDay ? `${dayLabel(payment.createdAt, t)} ${time}` : time;
  const meta = [channelLabel(payment, t), branchName, cashierName].filter(Boolean).join(' · ');
  return (
    <ListRow
      leading={<IconBadge icon={METHOD_ICON[payment.method]} tone={pres.tone === 'success' ? 'primary' : pres.tone} size={40} />}
      title={customerLabel(payment, t)}
      onPress={onPress}
      accessibilityLabel={`${customerLabel(payment, t)}, ${payment.currency} ${payment.amount}, ${t(`pstatus.${pres.key}`)}, ${when}`}
      trailing={
        <MoneyText
          amount={payment.amount}
          currency={payment.currency}
          variant="body"
          weight="bold"
          color={pres.key === 'failed' || pres.key === 'cancelled' || pres.key === 'expired' ? 'muted' : 'ink'}
          style={pres.key === 'failed' || pres.key === 'cancelled' || pres.key === 'expired' || pres.key === 'reversed' ? { textDecorationLine: 'line-through' } : undefined}
        />
      }
      subtitle={
        <View style={{ gap: 6 }}>
          <AppText variant="meta" color="muted" numberOfLines={1}>
            {meta}
          </AppText>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <PaymentStatusBadge payment={payment} />
            <AppText variant="meta" color="muted" tabular>
              {when}
            </AppText>
          </View>
        </View>
      }
    />
  );
}
