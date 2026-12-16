import type { TFunction } from 'i18next';

import type { IconName } from '@/components';
import type { Payment, PaymentMethod } from '@/api/schemas';
import { noBreak } from '@/lib/text';

export const METHOD_ICON: Record<PaymentMethod, IconName> = {
  MOBILE_MONEY: 'phone-portrait-outline',
  CARD_SOFTPOS: 'card-outline',
  QR: 'qr-code-outline',
  PAYMENT_LINK: 'link-outline',
};

export function methodLabel(m: string, t: TFunction): string {
  return t(`methods.${m}` as 'methods.MOBILE_MONEY', { defaultValue: m });
}

/** "M‑Pesa", "Visa •••• 4242", "QR · M‑Pesa"… */
export function channelLabel(p: Payment, t: TFunction): string {
  if (p.method === 'CARD_SOFTPOS') {
    const scheme = p.customer.cardScheme ? t(`schemes.${p.customer.cardScheme}` as 'schemes.VISA') : t('methods.CARD_SOFTPOS');
    return p.customer.cardLast4 ? `${scheme} •••• ${p.customer.cardLast4}` : scheme;
  }
  const prov = p.provider ? noBreak(p.provider.name) : '';
  if (p.method === 'MOBILE_MONEY') return prov || t('methods.MOBILE_MONEY');
  return prov ? `${methodLabel(p.method, t)} · ${prov}` : methodLabel(p.method, t);
}

/** Who paid, in the most useful masked form available. */
export function customerLabel(p: Payment, t: TFunction): string {
  return p.customer.name ?? p.customer.phoneMasked ?? (p.customer.cardLast4 ? `•••• ${p.customer.cardLast4}` : t('payments.walkIn'));
}
