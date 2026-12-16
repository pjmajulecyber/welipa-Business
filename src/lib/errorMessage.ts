import type { TFunction } from 'i18next';

import { isApiError } from '@/api/errors';

/**
 * Turns any error into a customer message that says what happened, whether money moved, and
 * what to do next. `context: 'money'` is used where a payment could have been involved.
 */
export function errorMessage(e: unknown, t: TFunction, context: 'general' | 'money' = 'general'): string {
  const code = isApiError(e) ? e.code : 'UNKNOWN';
  const key = `errors.${code}` as const;
  const text = t(key, { defaultValue: t('errors.UNKNOWN') });
  if (context === 'money' && (code === 'TIMEOUT' || code === 'SERVER_ERROR' || code === 'UNKNOWN')) {
    return `${text} ${t('errors.moneyMaybe')}`;
  }
  return text;
}
