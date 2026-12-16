import type { Payment } from '@/api/schemas';

import { presentPayment } from './status';

/** A receipt is a claim that money was received: only for verified, paid payments. */
export function canIssueReceipt(p: Payment) {
  return presentPayment(p).moneyReceived && p.verification.verified;
}
