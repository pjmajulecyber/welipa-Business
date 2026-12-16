import type { TFunction } from 'i18next';

import type { Capabilities, MethodAvailability, PaymentMethod } from '@/api/schemas';

export function availabilityOf(caps: Capabilities | undefined, m: PaymentMethod): MethodAvailability | undefined {
  return caps?.methods.find((x) => x.method === m);
}

/** One-line reason a method can't be offered right now. */
export function reasonText(a: MethodAvailability | undefined, t: TFunction): string | null {
  if (!a) return null;
  if (a.available) return null;
  return t(`availability.${a.reason ?? 'NOT_APPROVED'}` as 'availability.NOT_APPROVED');
}

export const METHOD_ORDER: PaymentMethod[] = ['MOBILE_MONEY', 'CARD_SOFTPOS', 'QR', 'PAYMENT_LINK'];
