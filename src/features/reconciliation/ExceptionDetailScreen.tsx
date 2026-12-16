import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { ReconActionRequest, ReconException, ResolutionCode } from '@/api/schemas';
import { AppText, Banner, Button, Card, ChoiceList, DetailRow, ErrorState, Grid, LoadingRows, Reveal, Screen, SectionHeader, Sheet, TextField } from '@/components';
import { businessTime, dayLabel } from '@/lib/dates';
import { errorMessage } from '@/lib/errorMessage';
import { formatMoney } from '@/lib/money';
import { useTheme } from '@/theme';

import { useReconAction, useReconException } from '../business/hooks';
import { useBranches } from '../me/hooks';
import { ExceptionStatusPill } from './ReconciliationScreen';

const CODES: ResolutionCode[] = ['PROVIDER_CORRECTED', 'REFUND_ISSUED', 'DUPLICATE_CONFIRMED', 'TIMING_DIFFERENCE', 'ESCALATED_TO_PROVIDER', 'OTHER'];
type Action = ReconActionRequest['action'];

type Side = NonNullable<ReconException['welipaRecord']>;

function RecordSide({ title, side, currency }: { title: string; side: Side | null; currency: string }) {
  const { t } = useTranslation();
  const { space, colors, radius } = useTheme();
  return (
    <View style={{ flexGrow: 1, gap: space[1], padding: space[4], borderRadius: radius.surface, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>
      <AppText variant="meta" color="muted" weight="semibold">
        {title}
      </AppText>
      {side ? (
        <>
          <AppText variant="subheading" tabular>
            {formatMoney(side.amount, currency)}
          </AppText>
          <AppText variant="meta">{side.reference}</AppText>
          <AppText variant="meta" color="muted">
            {`${side.status} · ${dayLabel(side.at, t)} ${businessTime(side.at)}`}
          </AppText>
        </>
      ) : (
        <AppText color="danger" weight="semibold">
          {t('recon.noRecord')}
        </AppText>
      )}
    </View>
  );
}

export function ExceptionDetailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { space, colors } = useTheme();
  const q = useReconException(id);
  const branches = useBranches();
  const act = useReconAction(id ?? '');
  const [action, setAction] = useState<Action | null>(null);
  const [note, setNote] = useState('');
  const [code, setCode] = useState<ResolutionCode | null>(null);
  const [touched, setTouched] = useState(false);
  const x = q.data;
  if (!x) {
    return (
      <Screen title={t('recon.exception')} back>
        {q.isError ? <ErrorState onRetry={() => void q.refetch()} /> : <LoadingRows rows={5} />}
      </Screen>
    );
  }
  const minNote = action === 'RESOLVE' ? 5 : action === 'INVESTIGATE' ? 0 : 3;
  const noteErr = note.trim().length < minNote ? t('recon.noteRequired', { count: minNote }) : null;
  const codeErr = action === 'RESOLVE' && !code ? t('recon.codeRequired') : null;

  const submit = () => {
    setTouched(true);
    if (!action || noteErr || codeErr) return;
    const n = note.trim();
    const req: ReconActionRequest = action === 'RESOLVE' ? { action, code: code as ResolutionCode, note: n } : action === 'INVESTIGATE' ? { action, note: n || null } : { action, note: n };
    act.mutate(req, {
      onSuccess: () => {
        setAction(null);
        setNote('');
        setCode(null);
        setTouched(false);
      },
    });
  };
  const open = (a: Action) => {
    act.reset();
    setTouched(false);
    setAction(a);
  };

  return (
    <Screen title={t(`recon.type.${x.type}`)} back onRefresh={() => void q.refetch()}>
      <Reveal>
        <Card style={{ gap: space[2] }}>
          <ExceptionStatusPill status={x.status} />
          <AppText>{x.summary}</AppText>
          <AppText variant="meta" color="muted">
            {t('recon.detected', { when: `${dayLabel(x.detectedAt, t)} ${businessTime(x.detectedAt)}` })}
          </AppText>
        </Card>
      </Reveal>
      <Banner tone="info" icon="lock-closed-outline" body={t('recon.auditNote')} />
      <SectionHeader title={t('recon.comparison')} />
      <Grid minItemWidth={240} maxColumns={2}>
        <RecordSide key="welipa" currency={x.currency} title={t('recon.welipaSide')} side={x.welipaRecord} />
        <RecordSide key="external" currency={x.currency} title={x.externalRecord ? t(`recon.side.${x.externalRecord.source}`) : t('recon.externalSide')} side={x.externalRecord} />
      </Grid>
      <Card style={{ gap: space[1] }}>
        {x.difference ? <DetailRow label={t('recon.difference')} value={formatMoney(x.difference, x.currency, { signed: true })} emphasis /> : null}
        {x.branchId ? <DetailRow label={t('detail.branch')} value={branches.byId.get(x.branchId)?.name ?? '—'} /> : null}
        {x.paymentId ? (
          <DetailRow label={t('recon.payment')}>
            <Button label={t('recon.openPayment')} compact variant="ghost" block={false} onPress={() => router.push(`/transactions/${x.paymentId}`)} />
          </DetailRow>
        ) : null}
        {x.settlementId ? (
          <DetailRow label={t('recon.settlement')}>
            <Button label={t('recon.openSettlement')} compact variant="ghost" block={false} onPress={() => router.push(`/settlements/${x.settlementId}`)} />
          </DetailRow>
        ) : null}
        {x.resolution ? <DetailRow label={t('recon.resolution')} value={`${t(`recon.code.${x.resolution.code}`)} — ${x.resolution.note}`} /> : null}
      </Card>
      <View style={{ gap: space[3] }}>
        {x.status === 'OPEN' ? <Button label={t('recon.investigate')} icon="search-outline" variant="secondary" onPress={() => open('INVESTIGATE')} /> : null}
        {x.status !== 'RESOLVED' ? <Button label={t('recon.resolve')} icon="checkmark-done-outline" onPress={() => open('RESOLVE')} /> : <Button label={t('recon.reopen')} icon="refresh-outline" variant="secondary" onPress={() => open('REOPEN')} />}
        <Button label={t('recon.addNote')} icon="create-outline" variant="ghost" onPress={() => open('NOTE')} />
      </View>
      <SectionHeader title={t('recon.audit')} />
      <Card style={{ gap: space[4] }}>
        {x.audit.map((a, i) => (
          <View key={`${a.at}-${i}`} style={{ flexDirection: 'row', gap: space[3] }}>
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 5, backgroundColor: a.action === 'RESOLVED' ? colors.success : colors.primary }} />
              {i < x.audit.length - 1 ? <View style={{ width: 2, flex: 1, backgroundColor: colors.line, marginTop: 4 }} /> : null}
            </View>
            <View style={{ flex: 1, gap: 2, paddingBottom: space[1] }}>
              <AppText weight="semibold">{t(`recon.auditAction.${a.action}`)}</AppText>
              {a.note ? <AppText>{a.note}</AppText> : null}
              <AppText variant="meta" color="muted">
                {`${a.actor} · ${dayLabel(a.at, t)} ${businessTime(a.at)}`}
              </AppText>
            </View>
          </View>
        ))}
      </Card>
      <Sheet visible={action !== null} title={action ? t(`recon.sheet.${action}`) : ''} onClose={() => setAction(null)} closeLabel={t('common.close')} footer={<Button label={t('recon.record')} loading={act.isPending} onPress={submit} />}>
        <View style={{ gap: space[4] }}>
          {action === 'RESOLVE' ? (
            <>
              <ChoiceList label={t('recon.resolutionCode')} value={code} onChange={setCode} choices={CODES.map((c) => ({ value: c, label: t(`recon.code.${c}`) }))} />
              {touched && codeErr ? (
                <AppText variant="meta" color="danger">
                  {codeErr}
                </AppText>
              ) : null}
            </>
          ) : null}
          <TextField label={t('recon.note')} value={note} onChangeText={setNote} multiline maxLength={500} error={touched ? noteErr : null} helper={t('recon.noteHelper')} style={{ minHeight: 96, textAlignVertical: 'top' }} />
          <Banner tone="info" body={t('recon.appendOnly')} />
          {act.isError ? <Banner tone="danger" body={errorMessage(act.error, t)} /> : null}
        </View>
      </Sheet>
    </Screen>
  );
}
