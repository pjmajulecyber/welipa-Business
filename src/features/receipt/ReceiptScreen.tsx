import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Banner, Button, EmptyState, ErrorState, Grid, LoadingRows, Pill, Screen, Segmented } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { employeeName, useBranches, useEmployees, useMe, useMerchant, usePermissions } from '../me/hooks';
import { usePayment } from '../payments/hooks';
import { canIssueReceipt } from '../payments/receipt';
import { useDemoTransaction } from '../tapdemo/store';
import { receiptFromDemo, receiptFromPayment, receiptRows, type PaperWidth, type ReceiptData } from './model';
import { downloadReceiptPdf, printReceipt, shareReceipt } from './output';
import { PosReceipt } from './PosReceipt';

type Notice = { tone: 'success' | 'danger'; text: string } | null;

/** The slip with its paper-width switch and the four receipt actions. */
function ReceiptView({ data, title }: { data: ReceiptData; title: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const [paper, setPaper] = useState<PaperWidth>(80);
  const [busy, setBusy] = useState<'print' | 'pdf' | 'share' | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const rows = useMemo(() => receiptRows(data, t), [data, t]);
  const docTitle = `${data.demo ? 'DEMO ' : ''}${t('receipt.screen.title')} ${data.reference}`;

  const run = async (kind: 'print' | 'pdf' | 'share') => {
    setBusy(kind);
    setNotice(null);
    try {
      if (kind === 'print') {
        await printReceipt(rows, paper, docTitle);
        setNotice({ tone: 'success', text: t('receipt.screen.printed') });
      } else if (kind === 'pdf') {
        await downloadReceiptPdf(rows, paper, docTitle, data.reference);
        setNotice({ tone: 'success', text: t('receipt.screen.downloaded') });
      } else {
        const r = await shareReceipt(rows, paper, docTitle, data.reference);
        setNotice({ tone: 'success', text: r === 'copied' ? t('receipt.screen.copied') : t('receipt.screen.shared') });
      }
    } catch {
      setNotice({ tone: 'danger', text: t('receipt.screen.failed') });
    } finally {
      setBusy(null);
    }
  };

  const footer = (
    <>
      <Button label={t('receipt.screen.print')} icon="print-outline" loading={busy === 'print'} onPress={() => void run('print')} />
      <Grid minItemWidth={150} maxColumns={2} gap={space[2]}>
        <View key="pdf">
          <Button label={t('receipt.screen.pdf')} icon="download-outline" variant="secondary" loading={busy === 'pdf'} onPress={() => void run('pdf')} />
        </View>
        <View key="share">
          <Button label={t('receipt.screen.share')} icon="share-outline" variant="secondary" loading={busy === 'share'} onPress={() => void run('share')} />
        </View>
      </Grid>
      <Button label={t('receipt.screen.done')} variant="ghost" onPress={() => router.replace('/')} />
    </>
  );

  return (
    <Screen title={title} back footer={footer}>
      {data.demo ? (
        <View style={{ alignItems: 'flex-start', gap: space[2] }}>
          <Pill label={t('tapDemo.badge')} tone="pending" icon="flask-outline" />
          <Banner tone="pending" icon="flask-outline" body={t('receipt.screen.demoNote')} />
        </View>
      ) : null}
      <Segmented
        label={t('receipt.screen.paper')}
        value={String(paper) as '58' | '80'}
        onChange={(v) => setPaper(v === '58' ? 58 : 80)}
        options={[
          { value: '58', label: t('receipt.screen.mm58') },
          { value: '80', label: t('receipt.screen.mm80') },
        ]}
      />
      <PosReceipt rows={rows} width={paper} label={docTitle} />
      {notice ? <Banner tone={notice.tone} body={notice.text} /> : null}
    </Screen>
  );
}

function NoReceipt({ title }: { title: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Screen title={title} back>
      <EmptyState icon="receipt-outline" title={t('receipt.screen.notAvailable')} body={t('receipt.screen.notAvailableBody')} action={{ label: t('receipt.screen.done'), onPress: () => router.replace('/') }} />
    </Screen>
  );
}

/** Receipt for a real payment. Refuses anything that is not SUCCESSFUL and verified. */
export function PaymentReceiptScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = usePayment(id);
  const me = useMe();
  const merchant = useMerchant();
  const branches = useBranches();
  const perms = usePermissions();
  const employees = useEmployees(perms.can('MANAGE_TEAM'));
  const title = t('receipt.screen.title');
  const p = q.data;

  if (!p) {
    return (
      <Screen title={title} back>
        {q.isError ? <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : <LoadingRows rows={6} />}
      </Screen>
    );
  }
  if (!canIssueReceipt(p)) return <NoReceipt title={title} />;

  const cashier = employeeName(employees.byId.get(p.cashierId)) || (p.cashierId === me.data?.employee.id ? employeeName(me.data.employee) : '') || null;
  const data = receiptFromPayment(p, { merchant: merchant.data, branch: branches.byId.get(p.branchId), cashier, terminalId: p.deviceId ? p.deviceId.toUpperCase() : null }, t);
  return <ReceiptView data={{ ...data, merchantId: data.merchantId?.toUpperCase() ?? null, demo: data.demo || p.sandbox }} title={title} />;
}

/** Receipt for an approved DEMO result. Declined demos get no receipt. */
export function DemoReceiptScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = useDemoTransaction(id);
  const title = t('receipt.screen.demoTitle');
  if (!d || d.status !== 'APPROVED') return <NoReceipt title={title} />;
  return <ReceiptView data={receiptFromDemo(d, t)} title={title} />;
}
