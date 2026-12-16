import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { ActivityEntry, Employee } from '@/api/schemas';
import { AppText, Pill } from '@/components';
import type { Tone } from '@/components/Tiles';
import { businessTime, dayLabel } from '@/lib/dates';
import { useTheme } from '@/theme';

export const STATUS_TONE: Record<Employee['status'], Tone> = { ACTIVE: 'success', INVITED: 'checking', SUSPENDED: 'danger', REMOVED: 'neutral' };

export function EmployeeStatusPill({ status }: { status: Employee['status'] }) {
  const { t } = useTranslation();
  return <Pill label={t(`team.status.${status}`)} tone={STATUS_TONE[status]} />;
}

export function initials(e: Pick<Employee, 'firstName' | 'lastName'>) {
  return `${e.firstName.charAt(0)}${e.lastName.charAt(0)}`.toUpperCase() || '•';
}

export function Avatar({ employee, size = 40 }: { employee: Pick<Employee, 'firstName' | 'lastName'>; size?: number }) {
  const { colors } = useTheme();
  return (
    <View accessible={false} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
      <AppText weight="bold" color="primary" style={{ fontSize: size * 0.36 }}>
        {initials(employee)}
      </AppText>
    </View>
  );
}

export function activityLine(a: ActivityEntry, t: TFunction) {
  return [t(`team.activity.${a.action}`), a.detail].filter(Boolean).join(' — ');
}

export function ActivityList({ items, nameOf, branchOf }: { items: ActivityEntry[]; nameOf?: (id: string) => string; branchOf?: (id: string) => string | undefined }) {
  const { t } = useTranslation();
  const { space, colors } = useTheme();
  if (items.length === 0)
    return (
      <AppText color="muted" style={{ padding: space[4] }}>
        {t('team.noActivity')}
      </AppText>
    );
  return (
    <View style={{ padding: space[4], gap: space[4] }}>
      {items.map((a) => (
        <View key={a.id} style={{ flexDirection: 'row', gap: space[3] }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 7, backgroundColor: colors.primary }} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText>{activityLine(a, t)}</AppText>
            <AppText variant="meta" color="muted">
              {[nameOf?.(a.employeeId), a.branchId ? branchOf?.(a.branchId) : null, a.deviceName, `${dayLabel(a.at, t)} ${businessTime(a.at)}`].filter(Boolean).join(' · ')}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}
