import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Device } from '@/api/schemas';
import { AppText, Banner, Button, Card, Chip, Divider, EmptyState, ErrorState, IconBadge, ListRow, LoadingRows, Pill, Reveal, Screen, Sheet } from '@/components';
import type { Tone } from '@/components/Tiles';
import { formatRelative } from '@/lib/dates';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { useDevices, useUpdateDevice } from '../business/hooks';
import { employeeName, useBranches, useEmployees } from '../me/hooks';

const SOFTPOS_TONE: Record<Device['softpos'], Tone> = { ACTIVE: 'success', ELIGIBLE: 'primary', PENDING_ACTIVATION: 'checking', NOT_ELIGIBLE: 'neutral', SUSPENDED: 'danger' };

export function DevicesScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const q = useDevices();
  const branches = useBranches();
  const employees = useEmployees();
  const update = useUpdateDevice();
  const [editing, setEditing] = useState<Device | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [empId, setEmpId] = useState<string | null>(null);

  return (
    <Screen title={t('devices.title')} back onRefresh={() => void q.refetch()}>
      <Banner tone="info" icon="card-outline" body={t('devices.intro')} />
      <Card padded={false}>
        {q.isPending ? (
          <LoadingRows rows={4} />
        ) : q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : (q.data ?? []).length === 0 ? (
          <EmptyState icon="phone-portrait-outline" title={t('devices.empty')} />
        ) : (
          q.data?.map((d, i) => (
            <Reveal key={d.id} index={i}>
              {i > 0 ? <Divider inset={space[4]} /> : null}
              <ListRow
                leading={<IconBadge icon={d.platform === 'ios' ? 'phone-portrait-outline' : d.platform === 'web' ? 'desktop-outline' : 'phone-portrait'} tone={SOFTPOS_TONE[d.softpos]} />}
                title={d.current ? `${d.name} · ${t('devices.thisDevice')}` : d.name}
                chevron
                onPress={() => {
                  setBranchId(d.branchId);
                  setEmpId(d.assignedEmployeeId);
                  setEditing(d);
                }}
                subtitle={
                  <View style={{ gap: 6 }}>
                    <AppText variant="meta" color="muted" numberOfLines={2}>
                      {[d.model, d.branchId ? branches.byId.get(d.branchId)?.name : t('devices.unassigned'), d.assignedEmployeeId ? employeeName(employees.byId.get(d.assignedEmployeeId)) : null, t('devices.seen', { when: formatRelative(d.lastSeenAt, t) })].filter(Boolean).join(' · ')}
                    </AppText>
                    <Pill label={t(`devices.softpos.${d.softpos}`)} tone={SOFTPOS_TONE[d.softpos]} icon="card-outline" />
                    {d.softposReason ? (
                      <AppText variant="meta" color="muted">
                        {d.softposReason}
                      </AppText>
                    ) : null}
                  </View>
                }
              />
            </Reveal>
          ))
        )}
      </Card>
      <Sheet
        visible={!!editing}
        title={editing?.name ?? ''}
        onClose={() => setEditing(null)}
        closeLabel={t('common.close')}
        footer={<Button label={t('common.save')} loading={update.isPending} onPress={() => editing && update.mutate({ id: editing.id, req: { branchId, assignedEmployeeId: empId } }, { onSuccess: () => setEditing(null) })} />}>
        <View style={{ gap: space[4] }}>
          <AppText weight="semibold">{t('devices.branch')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {branches.data?.map((b) => (
              <Chip key={b.id} label={b.name} selected={branchId === b.id} onPress={() => setBranchId(b.id)} />
            ))}
          </View>
          <AppText weight="semibold">{t('devices.assignee')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            <Chip label={t('devices.shared')} selected={!empId} onPress={() => setEmpId(null)} />
            {(employees.data ?? [])
              .filter((e) => e.status === 'ACTIVE' && (!branchId || e.branchIds.length === 0 || e.branchIds.includes(branchId)))
              .map((e) => (
                <Chip key={e.id} label={employeeName(e)} selected={empId === e.id} onPress={() => setEmpId(e.id)} />
              ))}
          </View>
          {update.isError ? <Banner tone="danger" body={errorMessage(update.error, t)} /> : null}
        </View>
      </Sheet>
    </Screen>
  );
}
