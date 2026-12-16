import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Button, Card, Divider, EmptyState, ErrorState, IconBadge, ListRow, LoadingRows, MoneyText, Pill, RankBars, Reveal, Screen, SectionHeader } from '@/components';
import { addDays, businessDayKey } from '@/lib/dates';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

import { useReport } from '../business/hooks';
import { employeeName, useBranches, useEmployees, useMarket, usePermissions } from '../me/hooks';

export function BranchesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const perms = usePermissions();
  const market = useMarket();
  const branches = useBranches();
  const employees = useEmployees(perms.can('MANAGE_TEAM'));
  const now = useNow(60_000);
  const to = businessDayKey(now, market.utcOffsetMinutes);
  const range = useMemo(() => ({ from: addDays(to, -29), to }), [to]);
  const report = useReport(range, perms.can('VIEW_REPORTS'));
  const sales = new Map((report.data?.byBranch ?? []).map((b) => [b.key, b]));

  return (
    <Screen title={t('branches.title')} back onRefresh={() => void branches.refetch()} footer={perms.can('MANAGE_BRANCHES') ? <Button label={t('branches.add')} icon="add" onPress={() => router.push('/branches/new')} /> : undefined}>
      {report.data && report.data.byBranch.length > 1 ? (
        <Reveal>
          <Card style={{ gap: space[3] }}>
            <SectionHeader title={t('branches.compare30')} />
            <RankBars label={t('branches.compareA11y')} currency={report.data.currency} items={report.data.byBranch.map((b) => ({ key: b.key, label: b.label, value: b.gross, count: b.count }))} />
          </Card>
        </Reveal>
      ) : null}
      <Card padded={false}>
        {branches.isPending ? (
          <LoadingRows rows={3} />
        ) : branches.isError ? (
          <ErrorState onRetry={() => void branches.refetch()} />
        ) : (branches.data ?? []).length === 0 ? (
          <EmptyState icon="storefront-outline" title={t('branches.empty')} />
        ) : (
          branches.data?.map((b, i) => {
            const s = sales.get(b.id);
            const mgr = b.managerId ? employeeName(employees.byId.get(b.managerId)) : '';
            return (
              <Reveal key={b.id} index={i}>
                {i > 0 ? <Divider inset={space[4]} /> : null}
                <ListRow
                  leading={<IconBadge icon="storefront-outline" tone={b.status === 'ACTIVE' ? 'primary' : 'neutral'} />}
                  title={b.name}
                  chevron
                  onPress={() => router.push(`/branches/${b.id}`)}
                  trailing={s ? <MoneyText amount={s.gross} currency={report.data?.currency ?? market.currency} variant="body" weight="bold" /> : undefined}
                  subtitle={
                    <View style={{ gap: 6 }}>
                      <ListMeta text={[`${b.address}, ${b.city}`, mgr ? t('branches.managedBy', { name: mgr }) : null].filter(Boolean).join(' · ')} />
                      {b.status !== 'ACTIVE' ? <Pill label={t('branches.inactive')} tone="neutral" icon="pause-circle-outline" /> : null}
                    </View>
                  }
                />
              </Reveal>
            );
          })
        )}
      </Card>
    </Screen>
  );
}

function ListMeta({ text }: { text: string }) {
  return (
    <AppText variant="meta" color="muted" numberOfLines={2}>
      {text}
    </AppText>
  );
}
