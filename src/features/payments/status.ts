import type { IconName } from '@/components';
import type { Tone } from '@/components/Tiles';

import type { Payment, SettlementStatus } from '@/api/schemas';

/**
 * THE mapping from Payment Engine status to what merchants see. Keep it in this file only.
 *
 * "Paid" requires SUCCESSFUL *and* backend verification. Anything unrecognised, or SUCCESSFUL
 * without verification, shows as "Checking" — never as paid, never as failed.
 */
export type MerchantStatus = 'starting' | 'sending' | 'waiting' | 'checking' | 'paid' | 'partlyRefunded' | 'refunded' | 'failed' | 'cancelled' | 'expired' | 'reversed';

export type StatusPresentation = { key: MerchantStatus; tone: Tone; icon: IconName; terminal: boolean; moneyReceived: boolean };

const P = (key: MerchantStatus, tone: Tone, icon: IconName, terminal: boolean, moneyReceived = false): StatusPresentation => ({ key, tone, icon, terminal, moneyReceived });

const CHECKING = P('checking', 'checking', 'help-circle-outline', false);

const MAP: Record<string, StatusPresentation> = {
  INITIATED: P('starting', 'neutral', 'ellipsis-horizontal', false),
  PROCESSING: P('sending', 'pending', 'paper-plane-outline', false),
  AWAITING_CONFIRMATION: P('waiting', 'pending', 'phone-portrait-outline', false),
  PENDING: CHECKING,
  SUCCESSFUL: P('paid', 'success', 'checkmark-circle', true, true),
  PARTIALLY_REFUNDED: P('partlyRefunded', 'success', 'return-down-back-outline', true, true),
  REFUNDED: P('refunded', 'neutral', 'return-down-back-outline', true),
  FAILED: P('failed', 'danger', 'close-circle', true),
  CANCELLED: P('cancelled', 'neutral', 'remove-circle-outline', true),
  EXPIRED: P('expired', 'neutral', 'alarm-outline', true),
  REVERSED: P('reversed', 'danger', 'arrow-undo-outline', true),
};

export function presentPayment(p: Pick<Payment, 'status' | 'verification'>): StatusPresentation {
  const base = Object.prototype.hasOwnProperty.call(MAP, p.status) ? (MAP[p.status] as StatusPresentation) : CHECKING;
  if (base.moneyReceived && !p.verification.verified) return CHECKING;
  return base;
}

export function presentSettlement(s: SettlementStatus): { key: string; tone: Tone; icon: IconName } | null {
  switch (s) {
    case 'UNSETTLED':
      return { key: 'unsettled', tone: 'checking', icon: 'hourglass-outline' };
    case 'PENDING':
      return { key: 'scheduled', tone: 'checking', icon: 'calendar-outline' };
    case 'PROCESSING':
      return { key: 'processing', tone: 'pending', icon: 'sync-outline' };
    case 'SETTLED':
      return { key: 'settled', tone: 'success', icon: 'business-outline' };
    case 'FAILED':
      return { key: 'failed', tone: 'danger', icon: 'alert-circle-outline' };
    case 'ON_HOLD':
      return { key: 'onHold', tone: 'pending', icon: 'pause-circle-outline' };
    default:
      return null;
  }
}

/** Status filter groups for the Transactions screen, built from the same mapping. */
export const STATUS_GROUPS: Record<string, string> = {
  paid: 'SUCCESSFUL,PARTIALLY_REFUNDED',
  pending: 'INITIATED,PROCESSING,AWAITING_CONFIRMATION,PENDING',
  failed: 'FAILED,CANCELLED,EXPIRED',
  refunded: 'REFUNDED,PARTIALLY_REFUNDED',
  reversed: 'REVERSED',
};

/** Polling interval for a live payment: fast at first, then backing off. */
export function pollInterval(p: Pick<Payment, 'status' | 'verification' | 'createdAt'> | undefined, now = Date.now()): number | false {
  if (!p) return 2000;
  if (presentPayment(p).terminal) return false;
  const age = now - Date.parse(p.createdAt);
  if (age < 60_000) return 1500;
  if (age < 3 * 60_000) return 5000;
  if (age < 15 * 60_000) return 15_000;
  return 30_000;
}
