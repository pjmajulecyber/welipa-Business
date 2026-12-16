import { useTranslation } from 'react-i18next';

import { formatAmountForSpeech, formatMoney, type Decimal } from '@/lib/money';
import { usePrefs } from '@/state/prefs';

import { AppText, type AppTextProps } from './AppText';

export function useMoneyLabel() {
  const { t } = useTranslation();
  return (amount: Decimal | string, currency: string) =>
    t('balance.a11yAmount', { amount: formatAmountForSpeech(amount, currency), currencyName: t(`currency.${currency}` as 'currency.TZS', { defaultValue: currency }) });
}

/**
 * Renders an amount via formatMoney with a spoken label ("50000 Tanzanian shillings").
 * `respectHide` masks it when the user has hidden balances.
 */
export function MoneyText({
  amount,
  currency,
  respectHide,
  signed,
  ...text
}: Omit<AppTextProps, 'children'> & { amount: Decimal | string; currency: string; respectHide?: boolean; signed?: boolean }) {
  const { t } = useTranslation();
  const hidden = usePrefs((s) => s.hideBalances) && !!respectHide;
  const label = useMoneyLabel();
  return (
    <AppText variant="amount" accessibilityLabel={hidden ? t('balance.hidden') : label(amount, currency)} {...text}>
      {formatMoney(amount, currency, { hidden, signed })}
    </AppText>
  );
}
