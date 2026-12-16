import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import type { Payment } from '@/api/schemas';
import { AppText, Banner, Button, Card, Chip, Divider, EmptyState, ErrorState, Grid, Icon, LoadingRows, Reveal, Screen, Segmented, Sheet, TextField } from '@/components';
import { businessTime, dayLabel } from '@/lib/dates';
import { shareCsv, toCsv } from '@/lib/documents';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { NotificationsBell } from '../business/shared';
import { employeeName, useBranches, useEmployees, useMarket, usePermissions } from '../me/hooks';
import { PaymentRow } from '../payments/components';
import { usePayments } from '../payments/hooks';
import { channelLabel, customerLabel, methodLabel } from '../payments/names';
import { presentPayment, STATUS_GROUPS } from '../payments/status';
import { DemoHistory } from '../tapdemo/DemoHistory';
import { activeFilterCount, DATE_RE, DEFAULT_FILTERS, toApiFilter, type TxFilters } from './filters';

const PERIODS = ['today', 'yesterday', '7d', '30d', 'custom'] as const;
const METHODS = ['MOBILE_MONEY', 'CARD_SOFTPOS', 'QR', 'PAYMENT_LINK'] as const;
const SETTLEMENT = ['UNSETTLED', 'PENDING', 'PROCESSING', 'SETTLED', 'ON_HOLD', 'FAILED'] as const;

function ChipGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      <AppText weight="semibold">{title}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>{children}</View>
    </View>
  );
}

export function TransactionsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const api = useApi();
  const { space } = useTheme();
  const market = useMarket();
  const perms = usePermissions();
  const branches = useBranches();
  const allBranches = perms.can('VIEW_ALL_TRANSACTIONS');
  const seesOthers = allBranches || perms.can('VIEW_BRANCH_TRANSACTIONS');
  const employees = useEmployees(seesOthers && perms.can('MANAGE_TEAM'));
  const [f, setF] = useState<TxFilters>(DEFAULT_FILTERS);
  const [draft, setDraft] = useState<TxFilters>(DEFAULT_FILTERS);
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const filter = useMemo(() => toApiFilter(f), [f]);
  const q = usePayments(filter, perms.loaded);
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  const count = activeFilterCount(f);
  const customInvalid = f.period === 'custom' && (!DATE_RE.test(f.from) || !DATE_RE.test(f.to) || f.from > f.to);

  const cashierName = (id: string) => employeeName(employees.byId.get(id));

  // Group rows under business-day headers.
  const groups = useMemo(() => {
    const out: { day: string; items: Payment[] }[] = [];
    for (const p of items) {
      const d = dayLabel(p.createdAt, t);
      const last = out[out.length - 1];
      if (last && last.day === d) last.items.push(p);
      else out.push({ day: d, items: [p] });
    }
    return out;
  }, [items, t]);

  const exportCsv = async () => {
    setExporting(true);
    setExportErr(null);
    try {
      const all: Payment[] = [];
      let cursor: string | null | undefined;
      do {
        const page = await api.listPayments({ ...filter, limit: 500, cursor: cursor ?? undefined });
        all.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor && all.length < 5000);
      const header = ['reference', 'date', 'time', 'method', 'channel', 'provider_reference', 'customer', 'amount', 'currency', 'fee', 'net', 'status', 'verified', 'settlement_status', 'refunded', 'branch', 'cashier'];
      const rows = all.map((p) => [
        p.reference,
        p.createdAt.slice(0, 10),
        businessTime(p.createdAt),
        methodLabel(p.method, t),
        channelLabel(p, t),
        p.providerReference ?? p.acquirerReference,
        customerLabel(p, t),
        p.amount,
        p.currency,
        p.fee,
        p.net,
        t(`pstatus.${presentPayment(p).key}`),
        p.verification.verified ? 'yes' : 'no',
        p.settlementStatus,
        p.refundedAmount,
        branches.byId.get(p.branchId)?.name ?? p.branchId,
        cashierName(p.cashierId) || p.cashierId,
      ]);
      await shareCsv(toCsv(header, rows), `welipa-transactions-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (e) {
      setExportErr(errorMessage(e, t));
    } finally {
      setExporting(false);
    }
  };

  const apply = () => {
    setF({ ...draft, q: f.q });
    setOpen(false);
  };

  return (
    <Screen
      width="wide"
      eyebrow={seesOthers || !perms.loaded ? t('tx.eyebrow') : t('tx.eyebrowOwn')}
      title={t('tx.title')}
      headerRight={<NotificationsBell />}
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching && !q.isFetchingNextPage}>
      <TextField
        label={t('tx.search')}
        placeholder={t('tx.searchPlaceholder')}
        value={f.q}
        onChangeText={(v) => setF((s) => ({ ...s, q: v }))}
        prefix={<Icon name="search" size={18} color="muted" />}
        returnKeyType="search"
        autoCorrect={false}
      />
      <Segmented label={t('tx.period')} value={f.period} onChange={(p) => setF((s) => ({ ...s, period: p }))} options={PERIODS.map((p) => ({ value: p, label: t(`tx.periods.${p}`) }))} />
      {f.period === 'custom' ? (
        <Grid minItemWidth={140} maxColumns={2}>
          <View key="c1">
            <TextField label={t('tx.from')} placeholder="2026-12-01" value={f.from} onChangeText={(v) => setF((s) => ({ ...s, from: v }))} autoCapitalize="none" maxLength={10} />
          </View>
          <View key="c2">
            <TextField label={t('tx.to')} placeholder="2026-12-15" value={f.to} onChangeText={(v) => setF((s) => ({ ...s, to: v }))} autoCapitalize="none" maxLength={10} />
          </View>
        </Grid>
      ) : null}
      {customInvalid && (f.from || f.to) ? <Banner tone="neutral" body={t('tx.customHint')} /> : null}
      <View style={{ flexDirection: 'row', gap: space[2], alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Button
            label={count ? t('tx.filtersN', { count }) : t('tx.filters')}
            icon="options-outline"
            variant="secondary"
            compact
            onPress={() => {
              setDraft(f);
              setOpen(true);
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button label={t('tx.export')} icon="download-outline" variant="secondary" compact loading={exporting} disabled={items.length === 0} onPress={() => void exportCsv()} />
        </View>
      </View>
      {count > 0 ? <Button label={t('tx.clear')} variant="ghost" compact onPress={() => setF({ ...DEFAULT_FILTERS, period: f.period, from: f.from, to: f.to, q: f.q })} /> : null}
      {exportErr ? <Banner tone="danger" body={exportErr} /> : null}
      {!seesOthers && perms.loaded ? <Banner tone="info" icon="person-outline" body={t('tx.ownOnly')} /> : null}

      {q.isPending ? (
        <Card padded={false}>
          <LoadingRows rows={6} />
        </Card>
      ) : q.isError ? (
        <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon="receipt-outline" title={t('tx.empty')} body={count || f.q ? t('tx.emptyFiltered') : t('tx.emptyBody')} />
      ) : (
        groups.map((g, gi) => (
          <Reveal key={g.day} index={Math.min(gi, 4)}>
            <View style={{ gap: space[2] }}>
              <AppText variant="meta" color="muted" weight="semibold" style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
                {g.day}
              </AppText>
              <Card padded={false}>
                {g.items.map((p, i) => (
                  <View key={p.id}>
                    {i > 0 ? <Divider inset={space[4]} /> : null}
                    <PaymentRow
                      payment={p}
                      branchName={allBranches && (branches.data?.length ?? 0) > 1 ? branches.byId.get(p.branchId)?.name : undefined}
                      cashierName={seesOthers ? cashierName(p.cashierId) || undefined : undefined}
                      onPress={() => router.push(`/transactions/${p.id}`)}
                    />
                  </View>
                ))}
              </Card>
            </View>
          </Reveal>
        ))
      )}
      {q.hasNextPage ? <Button label={t('tx.more')} variant="ghost" loading={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} /> : null}

      <DemoHistory />

      <Sheet
        visible={open}
        title={t('tx.filters')}
        onClose={() => setOpen(false)}
        closeLabel={t('common.close')}
        footer={
          <Grid minItemWidth={140} maxColumns={2}>
            <View key="c1">
              <Button label={t('tx.reset')} variant="secondary" onPress={() => setDraft({ ...DEFAULT_FILTERS, period: f.period, from: f.from, to: f.to })} />
            </View>
            <View key="c2">
              <Button label={t('tx.apply')} onPress={apply} />
            </View>
          </Grid>
        }>
        <View style={{ gap: space[5] }}>
          <ChipGroup title={t('tx.status')}>
            <Chip label={t('tx.any')} selected={!draft.statusGroup} onPress={() => setDraft((s) => ({ ...s, statusGroup: null }))} />
            {Object.keys(STATUS_GROUPS).map((g) => (
              <Chip key={g} label={t(`tx.groups.${g}` as 'tx.groups.paid')} selected={draft.statusGroup === g} onPress={() => setDraft((s) => ({ ...s, statusGroup: g }))} />
            ))}
          </ChipGroup>
          <ChipGroup title={t('tx.method')}>
            <Chip label={t('tx.any')} selected={!draft.method} onPress={() => setDraft((s) => ({ ...s, method: null }))} />
            {METHODS.map((m) => (
              <Chip key={m} label={methodLabel(m, t)} selected={draft.method === m} onPress={() => setDraft((s) => ({ ...s, method: m }))} />
            ))}
          </ChipGroup>
          <ChipGroup title={t('tx.provider')}>
            <Chip label={t('tx.any')} selected={!draft.providerId} onPress={() => setDraft((s) => ({ ...s, providerId: null }))} />
            {market.mobileMoney.map((p) => (
              <Chip key={p.id} label={p.name} selected={draft.providerId === p.id} onPress={() => setDraft((s) => ({ ...s, providerId: p.id }))} />
            ))}
          </ChipGroup>
          {allBranches && (branches.data?.length ?? 0) > 1 ? (
            <ChipGroup title={t('tx.branch')}>
              <Chip label={t('branches.all')} selected={!draft.branchId} onPress={() => setDraft((s) => ({ ...s, branchId: null }))} />
              {branches.data?.map((b) => (
                <Chip key={b.id} label={b.name} selected={draft.branchId === b.id} onPress={() => setDraft((s) => ({ ...s, branchId: b.id }))} />
              ))}
            </ChipGroup>
          ) : null}
          {seesOthers && employees.data ? (
            <ChipGroup title={t('tx.cashier')}>
              <Chip label={t('tx.anyone')} selected={!draft.cashierId} onPress={() => setDraft((s) => ({ ...s, cashierId: null }))} />
              {employees.data
                .filter((e) => e.status !== 'REMOVED' && (!draft.branchId || e.branchIds.length === 0 || e.branchIds.includes(draft.branchId)))
                .map((e) => (
                  <Chip key={e.id} label={employeeName(e)} selected={draft.cashierId === e.id} onPress={() => setDraft((s) => ({ ...s, cashierId: e.id }))} />
                ))}
            </ChipGroup>
          ) : null}
          <ChipGroup title={t('tx.settlement')}>
            <Chip label={t('tx.any')} selected={!draft.settlementStatus} onPress={() => setDraft((s) => ({ ...s, settlementStatus: null }))} />
            {SETTLEMENT.map((s) => (
              <Chip key={s} label={t(`tx.settlementStatus.${s}`)} selected={draft.settlementStatus === s} onPress={() => setDraft((d) => ({ ...d, settlementStatus: s }))} />
            ))}
          </ChipGroup>
        </View>
      </Sheet>
    </Screen>
  );
}
