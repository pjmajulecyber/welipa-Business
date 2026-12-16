import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { PaymentMethod } from '@/api/schemas';
import { AppText, Banner, Card, Divider, ErrorState, Icon, IconBadge, ListRow, LoadingRows, Pill, PressableScale, Reveal, Screen, SectionHeader } from '@/components';
import { useTheme } from '@/theme';

import { BranchScopePicker, NotificationsBell } from '../business/shared';
import { useLinks } from '../links/hooks';
import { useActiveBranch, useCapabilities, usePermissions, useSetActiveBranch } from '../me/hooks';
import { METHOD_ICON } from '../payments/names';
import { availabilityOf, METHOD_ORDER, reasonText } from './availability';

export function PaymentsHubScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space, colors, radius } = useTheme();
  const perms = usePermissions();
  const active = useActiveBranch();
  const setBranch = useSetActiveBranch();
  const caps = useCapabilities(active.id);
  const links = useLinks('ACTIVE', perms.can('MANAGE_PAYMENT_LINKS'));
  const sandbox = caps.data?.methods.some((m) => m.sandbox);

  const open = (m: PaymentMethod) => {
    if (m === 'PAYMENT_LINK') router.push('/links');
    else if (m === 'QR') router.push('/qr');
    else router.push({ pathname: '/accept', params: { method: m } });
  };

  return (
    <Screen width="wide" eyebrow={active.branch?.name} title={t('payments.title')} headerRight={<NotificationsBell />} onRefresh={() => void caps.refetch()}>
      <BranchScopePicker value={active.id} onChange={(id) => id && setBranch.mutate(id)} allowAll={false} />

      {perms.can('ACCEPT_PAYMENTS') ? (
        <Reveal>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={t('actions.accept')}
            onPress={() => router.push('/accept')}
            style={{ borderRadius: radius.hero, backgroundColor: colors.heroTop, padding: space[5], flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
            <View style={{ width: 52, height: 52, borderRadius: radius.control, backgroundColor: colors.heroSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="add" size={30} color="onHero" />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <AppText variant="heading" color="onHero">
                {t('actions.accept')}
              </AppText>
              <AppText color="onHeroMuted">{t('payments.acceptBody')}</AppText>
            </View>
            <Icon name="arrow-forward" color="onHero" />
          </PressableScale>
        </Reveal>
      ) : null}

      {sandbox ? <Banner tone="pending" icon="flask-outline" title={t('payments.sandboxTitle')} body={t('payments.sandboxBody')} /> : null}

      <SectionHeader title={t('payments.methods')} />
      {caps.isPending ? (
        <Card padded={false}>
          <LoadingRows rows={4} />
        </Card>
      ) : caps.isError ? (
        <ErrorState onRetry={() => void caps.refetch()} />
      ) : (
        <Reveal index={1}>
          <Card padded={false}>
            {METHOD_ORDER.map((m, i) => {
              const a = availabilityOf(caps.data, m);
              const reason = reasonText(a, t);
              const providers = a?.providers.filter((p) => p.available).map((p) => p.name.replace(/-/g, '‑')).join(' · ');
              return (
                <View key={m}>
                  {i > 0 ? <Divider inset={space[4]} /> : null}
                  <ListRow
                    leading={<IconBadge icon={METHOD_ICON[m]} tone={a?.available ? 'primary' : 'neutral'} />}
                    title={t(`methods.${m}`)}
                    subtitle={reason ?? (m === 'CARD_SOFTPOS' ? t('payments.cardSub') : providers || t(`payments.sub.${m}`))}
                    trailing={<Pill label={a?.available ? t('payments.available') : t('payments.unavailable')} tone={a?.available ? 'success' : 'neutral'} icon={a?.available ? 'checkmark-circle' : 'remove-circle-outline'} />}
                    onPress={() => open(m)}
                    chevron
                  />
                </View>
              );
            })}
          </Card>
        </Reveal>
      )}

      {perms.can('MANAGE_PAYMENT_LINKS') ? (
        <Reveal index={2}>
          <SectionHeader title={t('links.title')} actionLabel={t('links.new')} onAction={() => router.push('/links/new')} />
          <Card padded={false}>
            <ListRow
              leading={<IconBadge icon="link-outline" tone="primary" />}
              title={t('links.activeCount', { count: links.data?.length ?? 0 })}
              subtitle={t('links.manageSub')}
              onPress={() => router.push('/links')}
              chevron
            />
          </Card>
        </Reveal>
      ) : null}

      <Reveal index={3}>
        <Card padded={false}>
          <ListRow leading={<IconBadge icon="qr-code-outline" tone="primary" />} title={t('qr.counterTitle')} subtitle={t('qr.counterSub')} onPress={() => router.push('/qr')} chevron />
          <Divider inset={space[4]} />
          <ListRow leading={<IconBadge icon="phone-portrait-outline" tone="primary" />} title={t('devices.title')} subtitle={t('devices.hubSub')} onPress={() => router.push('/devices')} chevron />
        </Card>
      </Reveal>
    </Screen>
  );
}
