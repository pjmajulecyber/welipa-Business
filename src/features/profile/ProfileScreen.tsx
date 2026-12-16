import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import { AppText, Banner, Card, ConfirmDialog, Divider, ErrorState, IconBadge, ListRow, LoadingRows, Pill, Reveal, Screen, SectionHeader, Segmented } from '@/components';
import { DEV_TOOLS_ENABLED } from '@/dev/flags';
import { maskPhone } from '@/lib/mask';
import { usePrefs } from '@/state/prefs';
import { useTheme } from '@/theme';

import { useSession } from '../auth/session';
import { BranchScopePicker } from '../business/shared';
import { employeeName, useActiveBranch, useMe, useMerchant, usePermissions, useSetActiveBranch } from '../me/hooks';
import { Avatar } from '../team/shared';

export function ProfileScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const api = useApi();
  const { space } = useTheme();
  const me = useMe();
  const merchant = useMerchant();
  const perms = usePermissions();
  const active = useActiveBranch();
  const setBranch = useSetActiveBranch();
  const signOut = useSession((s) => s.signOut);
  const lock = useSession((s) => s.lock);
  const themeMode = usePrefs((s) => s.themeMode);
  const setThemeMode = usePrefs((s) => s.setThemeMode);
  const [confirm, setConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const e = me.data?.employee;
  const multiBranch = !e || e.branchIds.length !== 1;

  const logout = async () => {
    setLeaving(true);
    try {
      await api.logout();
    } catch {
      // Signing out on this device must work even offline.
    }
    await signOut('loggedOut');
  };

  const rows = [
    { icon: 'notifications-outline' as const, title: t('profile.notifications'), href: '/notifications' as const },
    { icon: 'options-outline' as const, title: t('profile.notificationSettings'), href: '/notification-settings' as const },
    ...(perms.can('MANAGE_DEVICES') ? [{ icon: 'phone-portrait-outline' as const, title: t('business.devices'), href: '/devices' as const }] : []),
    ...(DEV_TOOLS_ENABLED ? [{ icon: 'construct-outline' as const, title: t('dev.title'), href: '/dev' as const }] : []),
  ];

  return (
    <Screen eyebrow={t('profile.eyebrow')} title={t('profile.title')} onRefresh={() => void me.refetch()}>
      {me.isPending ? (
        <LoadingRows rows={2} />
      ) : me.isError || !e ? (
        <ErrorState onRetry={() => void me.refetch()} />
      ) : (
        <Reveal>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
            <Avatar employee={e} size={56} />
            <View style={{ flex: 1, gap: 4 }}>
              <AppText variant="subheading">{employeeName(e)}</AppText>
              <AppText color="muted">{maskPhone(e.phone)}</AppText>
              <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
                <Pill label={t(`roles.${e.role}`)} tone="primary" icon="ribbon-outline" />
                {merchant.data ? <Pill label={merchant.data.tradingName} tone="neutral" icon="storefront-outline" /> : null}
              </View>
            </View>
          </Card>
        </Reveal>
      )}

      {perms.can('ACCEPT_PAYMENTS') ? (
        <>
          <SectionHeader title={t('profile.workingAt')} />
          <Card style={{ gap: space[3] }}>
            <AppText color="muted">{t('profile.workingAtHelp')}</AppText>
            {multiBranch ? <BranchScopePicker value={active.id} onChange={(id) => id && setBranch.mutate(id)} allowAll={false} /> : null}
            <AppText weight="semibold">{active.branch?.name ?? t('profile.noBranch')}</AppText>
          </Card>
          {setBranch.isError ? <Banner tone="danger" body={t('errors.UNKNOWN')} /> : null}
        </>
      ) : null}

      <SectionHeader title={t('profile.appearance')} />
      <Segmented label={t('profile.theme')} value={themeMode} onChange={setThemeMode} options={(['system', 'light', 'dark'] as const).map((m) => ({ value: m, label: t(`profile.themes.${m}`) }))} />

      <SectionHeader title={t('profile.more')} />
      <Card padded={false}>
        {rows.map((r, i) => (
          <View key={r.href}>
            {i > 0 ? <Divider inset={space[4]} /> : null}
            <ListRow leading={<IconBadge icon={r.icon} tone="neutral" size={36} />} title={r.title} chevron onPress={() => router.push(r.href)} />
          </View>
        ))}
      </Card>

      <SectionHeader title={t('profile.security')} />
      <Card padded={false}>
        <ListRow leading={<IconBadge icon="lock-closed-outline" tone="neutral" size={36} />} title={t('profile.lockNow')} subtitle={t('profile.lockHelp')} onPress={lock} />
        <Divider inset={space[4]} />
        <ListRow leading={<IconBadge icon="log-out-outline" tone="danger" size={36} />} title={t('profile.signOut')} onPress={() => setConfirm(true)} />
      </Card>
      <AppText variant="meta" color="muted" align="center">
        {t('profile.version', { version: Constants.expoConfig?.version ?? '1.0.0' })}
      </AppText>
      <ConfirmDialog visible={confirm} title={t('profile.signOutTitle')} body={t('profile.signOutBody')} confirmLabel={t('profile.signOut')} cancelLabel={t('common.cancel')} destructive loading={leaving} onConfirm={() => void logout()} onCancel={() => setConfirm(false)} />
    </Screen>
  );
}
