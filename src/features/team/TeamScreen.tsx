import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Button, Card, Divider, EmptyState, ErrorState, ListRow, LoadingRows, Reveal, Screen, Segmented } from '@/components';
import { useTheme } from '@/theme';

import { useActivity } from '../business/hooks';
import { employeeName, useBranches, useEmployees } from '../me/hooks';
import { ActivityList, Avatar, EmployeeStatusPill } from './shared';

export function TeamScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const [tab, setTab] = useState<'people' | 'activity'>('people');
  const employees = useEmployees();
  const branches = useBranches();
  const activity = useActivity(undefined, tab === 'activity');
  const list = (employees.data ?? []).filter((e) => e.status !== 'REMOVED');
  const order = { OWNER: 0, ADMIN: 1, ACCOUNTANT: 2, BRANCH_MANAGER: 3, CASHIER: 4 } as const;
  list.sort((a, b) => order[a.role] - order[b.role] || a.firstName.localeCompare(b.firstName));

  return (
    <Screen
      width="wide"
      title={t('team.title')}
      back
      onRefresh={() => void employees.refetch()}
      headerRight={<Button label={t('team.roles')} compact variant="ghost" block={false} onPress={() => router.push('/team/roles')} />}
      footer={<Button label={t('team.invite')} icon="person-add-outline" onPress={() => router.push('/team/invite')} />}>
      <Segmented label={t('team.view')} value={tab} onChange={setTab} options={[{ value: 'people', label: t('team.people') }, { value: 'activity', label: t('team.activityTab') }]} />
      {tab === 'people' ? (
        <Card padded={false}>
          {employees.isPending ? (
            <LoadingRows rows={5} />
          ) : employees.isError ? (
            <ErrorState onRetry={() => void employees.refetch()} />
          ) : list.length === 0 ? (
            <EmptyState icon="people-outline" title={t('team.empty')} />
          ) : (
            list.map((e, i) => (
              <Reveal key={e.id} index={Math.min(i, 6)}>
                {i > 0 ? <Divider inset={space[4]} /> : null}
                <ListRow
                  leading={<Avatar employee={e} />}
                  title={employeeName(e)}
                  chevron
                  onPress={() => router.push(`/team/${e.id}`)}
                  subtitle={
                    <View style={{ gap: 6 }}>
                      <AppText variant="meta" color="muted">
                        {[t(`roles.${e.role}`), e.branchIds.length ? e.branchIds.map((b) => branches.byId.get(b)?.name ?? b).join(', ') : t('team.allBranches')].join(' · ')}
                      </AppText>
                      {e.status !== 'ACTIVE' ? <EmployeeStatusPill status={e.status} /> : null}
                    </View>
                  }
                />
              </Reveal>
            ))
          )}
        </Card>
      ) : (
        <Card padded={false}>
          {activity.isPending ? (
            <LoadingRows rows={5} />
          ) : (
            <ActivityList items={activity.data ?? []} nameOf={(id) => employeeName(employees.byId.get(id))} branchOf={(id) => branches.byId.get(id)?.name} />
          )}
        </Card>
      )}
    </Screen>
  );
}
