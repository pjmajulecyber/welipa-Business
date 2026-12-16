import type { TFunction } from 'i18next';

import type { Payment } from '@/api/schemas';
import { businessTime, dayLabel } from '@/lib/dates';
import { documentHtml, sharePdf } from '@/lib/documents';
import { formatMoney } from '@/lib/money';

import { channelLabel, customerLabel, methodLabel } from './names';
import { presentPayment } from './status';

/** A receipt is a claim that money was received: only for verified, paid payments. */
export function canIssueReceipt(p: Payment) {
  return presentPayment(p).moneyReceived && p.verification.verified;
}

export async function shareReceipt(p: Payment, ctx: { merchant: string; branch: string; cashier: string }, t: TFunction) {
  if (!canIssueReceipt(p)) throw new Error('Receipt only for verified payments');
  const rows: [string, string][] = [
    [t('receipt.amount'), formatMoney(p.amount, p.currency)],
    [t('receipt.method'), `${methodLabel(p.method, t)} · ${channelLabel(p, t)}`],
    [t('receipt.customer'), customerLabel(p, t)],
    [t('receipt.reference'), p.reference],
    ...(p.providerReference ? ([[t('receipt.providerRef'), p.providerReference]] as [string, string][]) : []),
    ...(p.acquirerReference ? ([[t('receipt.authCode'), p.acquirerReference]] as [string, string][]) : []),
    [t('receipt.date'), `${dayLabel(p.verification.verifiedAt ?? p.createdAt, t)} ${businessTime(p.verification.verifiedAt ?? p.createdAt)}`],
    [t('receipt.branch'), ctx.branch],
    [t('receipt.servedBy'), ctx.cashier],
    ...(p.description ? ([[t('receipt.note'), p.description]] as [string, string][]) : []),
    ...(p.refundedAmount !== '0' ? ([[t('receipt.refunded'), formatMoney(p.refundedAmount, p.currency)]] as [string, string][]) : []),
  ];
  const html = documentHtml({ title: ctx.merchant, subtitle: t('receipt.title'), sections: [{ rows }], footer: t('receipt.footer'), demoLabel: t('receipt.demo') });
  await sharePdf(html, p.reference);
}
