import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import { AppText, Button, Card, DetailRow, Divider, ErrorState, HeroSurface, IconBadge, ListRow, LoadingRows, MoneyText, Pill, Reveal, Screen, SectionHeader, StatTile } from '@/components';
import { useTheme } from '@/theme';

import { useBranch } from '../business/hooks';
import { employeeName, useEmployees, usePermissions } from '../me/hooks';
import { methodLabel } from '../payments/names';
import { qk } from '../queryKeys';

export function BranchDetailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const api = useApi();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { space } = useTheme();
  const perms = usePermissions();
  const branch = useBranch(id);
  const employees = useEmployees(perms.can('MANAGE_TEAM'));
  const dash = useQuery({ queryKey: qk.dashboard(id ?? null), queryFn: () => api.getDashboard(id ?? null), enabled: !!id });
  const b = branch.data;
  if (!b) {
    return (
      <Screen title={t('branches.branch')} back>
        {branch.isError ? <ErrorState onRetry={() => void branch.refetch()} /> : <LoadingRows rows={4} />}
      </Screen>
    );
  }
  const team = (employees.data ?? []).filter((e) => e.branchIds.includes(b.id) && e.status !== 'REMOVED');
  const d = dash.data;
  return (
    <Screen title={b.name} back onRefresh={() => void dash.refetch()} headerRight={perms.can('MANAGE_BRANCHES') ? <Button label={t('common.edit')} compact variant="ghost" block={false} onPress={() => router.push(`/branches/edit/${b.id}`)} /> : undefined}>
      <Reveal>
        <HeroSurface>
          <View style={{ gap: space[2] }}>
            <AppText variant="meta" color="onHeroMuted">
              {t('branches.todaySales')}
            </AppText>
            {d ? <MoneyText amount={d.today.grossSales} currency={d.currency} variant="display" color="onHero" /> : <AppText color="onHero">…</AppText>}
            <AppText variant="meta" color="onHeroMuted">
              {d ? t('dashboard.todayCounts', { ok: d.today.successful, pending: d.today.pending, failed: d.today.failed }) : ''}
            </AppText>
          </View>
        </HeroSurface>
      </Reveal>
      {d ? (
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          <StatTile icon="calendar-outline" tone="primary" label={t('dashboard.week')} value={<MoneyText amount={d.week.gross} currency={d.currency} variant="subheading" />} caption={t('dashboard.txCount', { count: d.week.count })} />
          <StatTile icon="calendar" tone="primary" label={t('dashboard.month')} value={<MoneyText amount={d.month.gross} currency={d.currency} variant="subheading" />} caption={t('dashboard.txCount', { count: d.month.count })} />
        </View>
      ) : null}
      <Card style={{ gap: space[1] }}>
        <DetailRow label={t('branches.status')}>
          <Pill label={t(b.status === 'ACTIVE' ? 'branches.active' : 'branches.inactive')} tone={b.status === 'ACTIVE' ? 'success' : 'neutral'} />
        </DetailRow>
        <DetailRow label={t('branches.address')} value={`${b.address}, ${b.city}`} />
        {b.phone ? <DetailRow label={t('branches.phone')} value={b.phone} /> : null}
        <DetailRow label={t('branches.manager')} value={b.managerId ? employeeName(employees.byId.get(b.managerId)) || '—' : t('branches.noManager')} />
        <DetailRow label={t('branches.till')} value={b.tillLabel ?? t('branches.tillPending')} />
        <DetailRow label={t('branches.methods')} value={b.enabledMethods.map((m) => methodLabel(m, t)).join(', ') || t('branches.noMethods')} />
      </Card>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <Button label={t('branches.viewTx')} icon="receipt-outline" variant="secondary" onPress={() => router.push('/transactions')} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label={t('business.counterQr')} icon="qr-code-outline" variant="secondary" onPress={() => router.push('/qr')} />
        </View>
      </View>
      {perms.can('MANAGE_TEAM') ? (
        <>
          <SectionHeader title={t('branches.team', { count: team.length })} />
          <Card padded={false}>
            {team.length === 0 ? (
              <View style={{ padding: space[4] }}>
                <AppText color="muted">{t('branches.noTeam')}</AppText>
              </View>
            ) : (
              team.map((e, i) => (
                <View key={e.id}>
                  {i > 0 ? <Divider inset={space[4]} /> : null}
                  <ListRow leading={<IconBadge icon="person-outline" tone="neutral" />} title={employeeName(e)} subtitle={t(`roles.${e.role}`)} chevron onPress={() => router.push(`/team/${e.id}`)} />
                </View>
              ))
            )}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
