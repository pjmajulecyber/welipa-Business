import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Role } from '@/api/schemas';
import { AppText, Banner, Button, Card, Chip, ConfirmDialog, DetailRow, ErrorState, LoadingRows, Pill, Reveal, Screen, SectionHeader, Sheet, ChoiceList } from '@/components';
import { BUSINESS_WIDE_ROLES } from '@/domain/roles';
import { formatRelative } from '@/lib/dates';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { useActivity, useDevices, useEmployee, useUpdateEmployee } from '../business/hooks';
import { employeeName, useBranches, useMe, usePermissions } from '../me/hooks';
import { INVITABLE } from './InviteScreen';
import { ActivityList, Avatar, EmployeeStatusPill } from './shared';

export function EmployeeDetailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { space } = useTheme();
  const me = useMe();
  const perms = usePermissions();
  const q = useEmployee(id);
  const branches = useBranches();
  const devices = useDevices(perms.can('MANAGE_DEVICES'));
  const activity = useActivity({ employeeId: id });
  const update = useUpdateEmployee(id ?? '');
  const [editing, setEditing] = useState(false);
  const [role, setRole] = useState<Exclude<Role, 'OWNER'>>('CASHIER');
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<null | 'SUSPENDED' | 'ACTIVE' | 'REMOVED'>(null);
  const e = q.data;
  if (!e) {
    return (
      <Screen title={t('team.member')} back>
        {q.isError ? <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : <LoadingRows rows={4} />}
      </Screen>
    );
  }
  const isSelf = me.data?.employee.id === e.id;
  const editable = e.role !== 'OWNER' && !isSelf && e.status !== 'REMOVED';
  const wide = BUSINESS_WIDE_ROLES.includes(role);
  const empDevices = (devices.data ?? []).filter((d) => d.assignedEmployeeId === e.id);

  return (
    <Screen title={employeeName(e)} back onRefresh={() => void q.refetch()}>
      <Reveal>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
          <Avatar employee={e} size={56} />
          <View style={{ flex: 1, gap: 4 }}>
            <AppText variant="subheading">{employeeName(e)}</AppText>
            <AppText color="muted">{t(`roles.${e.role}`)}</AppText>
            <EmployeeStatusPill status={e.status} />
          </View>
        </Card>
      </Reveal>
      {e.status === 'INVITED' ? <Banner tone="checking" body={t('team.invitedNote')} /> : null}
      {e.status === 'SUSPENDED' ? <Banner tone="danger" body={t('team.suspendedNote')} /> : null}
      <Card style={{ gap: space[1] }}>
        <DetailRow label={t('team.phone')} value={e.phone} />
        {e.email ? <DetailRow label={t('team.email')} value={e.email} /> : null}
        <DetailRow label={t('team.branches')} value={e.branchIds.length ? e.branchIds.map((b) => branches.byId.get(b)?.name ?? b).join(', ') : t('team.allBranches')} />
        <DetailRow label={t('team.lastActive')} value={e.lastActiveAt ? formatRelative(e.lastActiveAt, t) : t('team.never')} />
        {empDevices.length ? <DetailRow label={t('team.devices')} value={empDevices.map((d) => d.name).join(', ')} /> : null}
      </Card>
      <SectionHeader title={t('team.permissions')} />
      <Card style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {e.permissions.map((p) => (
          <Pill key={p} label={t(`perm.${p}`)} tone="success" icon="checkmark" />
        ))}
      </Card>
      {editable ? (
        <View style={{ gap: space[3] }}>
          <Button
            label={t('team.changeRole')}
            icon="swap-horizontal-outline"
            variant="secondary"
            onPress={() => {
              setRole(e.role as Exclude<Role, 'OWNER'>);
              setBranchIds(e.branchIds);
              setEditing(true);
            }}
          />
          {e.status === 'SUSPENDED' ? (
            <Button label={t('team.reactivate')} icon="play-circle-outline" variant="secondary" onPress={() => setConfirm('ACTIVE')} />
          ) : (
            <Button label={t('team.suspend')} icon="pause-circle-outline" variant="secondary" onPress={() => setConfirm('SUSPENDED')} />
          )}
          <Button label={t('team.remove')} icon="trash-outline" variant="danger" onPress={() => setConfirm('REMOVED')} />
        </View>
      ) : e.role === 'OWNER' ? (
        <Banner tone="info" body={t('team.ownerNote')} />
      ) : null}
      {update.isError ? <Banner tone="danger" body={errorMessage(update.error, t)} /> : null}
      <SectionHeader title={t('team.recentActivity')} />
      <Card padded={false}>{activity.isPending ? <LoadingRows rows={3} /> : <ActivityList items={(activity.data ?? []).slice(0, 15)} branchOf={(b) => branches.byId.get(b)?.name} />}</Card>

      <Sheet
        visible={editing}
        title={t('team.changeRole')}
        onClose={() => setEditing(false)}
        closeLabel={t('common.close')}
        footer={
          <Button
            label={t('common.save')}
            loading={update.isPending}
            disabled={!wide && branchIds.length === 0}
            onPress={() => update.mutate({ role, branchIds: wide ? [] : branchIds }, { onSuccess: () => setEditing(false) })}
          />
        }>
        <View style={{ gap: space[4] }}>
          <ChoiceList label={t('team.role')} value={role} onChange={setRole} choices={INVITABLE.filter((r) => r !== 'ADMIN' || perms.role === 'OWNER').map((r) => ({ value: r, label: t(`roles.${r}`), description: t(`roles.desc.${r}`) }))} />
          {!wide ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              {branches.data?.map((b) => (
                <Chip key={b.id} label={b.name} selected={branchIds.includes(b.id)} onPress={() => setBranchIds((ids) => (ids.includes(b.id) ? ids.filter((x) => x !== b.id) : role === 'CASHIER' ? [b.id] : [...ids, b.id]))} />
              ))}
            </View>
          ) : null}
        </View>
      </Sheet>
      <ConfirmDialog
        visible={confirm !== null}
        title={confirm ? t(`team.confirm.${confirm}.title`, { name: employeeName(e) }) : ''}
        body={confirm ? t(`team.confirm.${confirm}.body`) : ''}
        confirmLabel={confirm ? t(`team.confirm.${confirm}.cta`) : ''}
        cancelLabel={t('common.cancel')}
        destructive={confirm !== 'ACTIVE'}
        loading={update.isPending}
        onConfirm={() =>
          confirm &&
          update.mutate(
            { status: confirm },
            {
              onSettled: () => setConfirm(null),
              onSuccess: () => {
                if (confirm === 'REMOVED') router.back();
              },
            },
          )
        }
        onCancel={() => setConfirm(null)}
      />
    </Screen>
  );
}
