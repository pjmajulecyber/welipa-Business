import { Decimal } from 'decimal.js';

import type { PaymentMethod } from '../schemas';

/**
 * EVERYTHING HERE IS INVENTED FOR THE DEMO. No integration with Safaricom (Daraja), Airtel,
 * Telkom, any acquirer, SoftPOS vendor or KE-QR participant has been confirmed. Fees, limits
 * and settlement times are placeholders until commercial agreements exist.
 */

export const MOCK_OTP = '123456';

export const PROVIDERS = {
  'mpesa-ke': { id: 'mpesa-ke', name: 'M-Pesa', available: true, note: null as string | null },
  'airtel-ke': { id: 'airtel-ke', name: 'Airtel Money', available: true, note: null as string | null },
  'tkash-ke': { id: 'tkash-ke', name: 'T-Kash', available: false, note: 'Integration not available yet' as string | null },
};
export type ProviderId = keyof typeof PROVIDERS;

export const ACQUIRER = { id: 'acq-demo', name: 'Card acquirer (demo)' };

/** Merchant discount rates (invented). */
export const FEE_RATE: Record<PaymentMethod, string> = {
  MOBILE_MONEY: '0.0055',
  QR: '0.0055',
  PAYMENT_LINK: '0.015',
  CARD_SOFTPOS: '0.029',
};

export const LIMITS = { minAmount: '10', maxAmount: '250000' };

export function feeFor(method: PaymentMethod, amount: string): string {
  return new Decimal(amount).times(FEE_RATE[method]).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function netFor(amount: string, fee: string): string {
  return new Decimal(amount).minus(fee).toFixed(2);
}

export const FIRST_NAMES = ['JOHN', 'MARY', 'JOSEPH', 'ESTHER', 'DAVID', 'NANCY', 'PETER', 'JANE', 'SAMUEL', 'MERCY', 'KEVIN', 'FAITH', 'BRIAN', 'ANN', 'DENNIS', 'CAROLINE', 'ALI', 'HALIMA', 'MOSES', 'IRENE'];
export const LAST_INITIALS = ['K', 'W', 'O', 'M', 'N', 'A', 'C', 'J'];
