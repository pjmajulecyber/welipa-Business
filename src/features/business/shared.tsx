import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { Merchant } from '@/api/schemas';
import { AppText, Banner, Button, Divider, Icon, ListRow, Sheet } from '@/components';
import { useTheme } from '@/theme';

import { useBranches } from '../me/hooks';
import { useUnreadCount } from '../notifications/hooks';

/** Bell with an unread count shown beside the icon, inside the same button (no overlay). */
export function NotificationsBell() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, radius, space, touch } = useTheme();
  const unread = useUnreadCount();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={unread ? t('notifications.unreadA11y', { count: unread }) : t('notifications.title')}
      onPress={() => router.push('/notifications')}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[1], minWidth: touch, height: touch, paddingHorizontal: space[2], borderRadius: radius.control, backgroundColor: pressed ? colors.primarySoft : 'transparent' })}>
      <Icon name="notifications-outline" />
      {unread > 0 ? (
        <View style={{ minWidth: 20, height: 20, borderRadius: radius.pill, paddingHorizontal: 5, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' }}>
          <AppText variant="meta" color="onPrimary" weight="bold" allowFontScaling={false} style={{ fontSize: 11, lineHeight: 14 }}>
            {unread > 9 ? '9+' : unread}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * Chip that opens a sheet to choose which branch a screen shows. `allowAll` adds "All branches"
 * (only for people who can see every branch).
 */
export function BranchScopePicker({ value, onChange, allowAll }: { value: string | null; onChange: (id: string | null) => void; allowAll: boolean }) {
  const { t } = useTranslation();
  const { colors, radius, space } = useTheme();
  const branches = useBranches();
  const [open, setOpen] = useState(false);
  const label = value ? (branches.byId.get(value)?.name ?? t('branches.branch')) : t('branches.all');
  const list = branches.data ?? [];
  if (!allowAll && list.length <= 1) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('branches.scopeA11y', { branch: label })}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', maxWidth: '100%', minHeight: 36, paddingVertical: space[1], paddingHorizontal: space[3], borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: pressed ? colors.surfaceAlt : colors.surface })}>
        <Icon name="storefront-outline" size={16} color="primary" />
        <AppText variant="meta" weight="semibold" style={{ flexShrink: 1 }}>
          {label}
        </AppText>
        <Icon name="chevron-down" size={14} color="muted" />
      </Pressable>
      <Sheet visible={open} title={t('branches.choose')} onClose={() => setOpen(false)} closeLabel={t('common.close')}>
        <View style={{ borderRadius: radius.surface, borderWidth: 1, borderColor: colors.line }}>
          {allowAll ? (
            <ListRow
              title={t('branches.all')}
              subtitle={t('branches.count', { count: list.length })}
              leading={<Icon name="layers-outline" color="primary" />}
              trailing={value === null ? <Icon name="checkmark" color="primary" /> : undefined}
              onPress={() => {
                onChange(null);
                setOpen(false);
              }}
            />
          ) : null}
          {list.map((b, i) => (
            <View key={b.id}>
              {i > 0 || allowAll ? <Divider inset={space[4]} /> : null}
              <ListRow
                title={b.name}
                subtitle={`${b.address} · ${b.city}`}
                leading={<Icon name="storefront-outline" color="primary" />}
                trailing={value === b.id ? <Icon name="checkmark" color="primary" /> : undefined}
                onPress={() => {
                  onChange(b.id);
                  setOpen(false);
                }}
              />
            </View>
          ))}
        </View>
      </Sheet>
    </>
  );
}

/** Explains verification state and what it unlocks. Hidden once verified. */
export function KybBanner({ merchant }: { merchant: Merchant }) {
  const { t } = useTranslation();
  const router = useRouter();
  if (merchant.kybStatus === 'VERIFIED') return null;
  const tone = merchant.kybStatus === 'SUSPENDED' ? 'danger' : merchant.kybStatus === 'RESTRICTED' ? 'pending' : merchant.kybStatus === 'UNDER_REVIEW' ? 'checking' : 'info';
  return (
    <Banner
      tone={tone}
      icon="shield-checkmark-outline"
      title={t(`kyb.status.${merchant.kybStatus}`)}
      body={merchant.kybNote ?? t(`kyb.explain.${merchant.kybStatus}`)}
      action={merchant.kybStatus === 'UNVERIFIED' ? <Button compact block={false} variant="secondary" label={t('kyb.start')} onPress={() => router.push('/verification')} /> : null}
    />
  );
}
