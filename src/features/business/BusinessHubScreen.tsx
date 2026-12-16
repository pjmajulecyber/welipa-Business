import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Permission } from '@/api/schemas';
import { AppText, Card, Divider, ErrorState, Grid, HeroSurface, type IconName, IconBadge, ListRow, LoadingRows, Pill, Reveal, Screen, Section } from '@/components';
import type { Tone } from '@/components/Tiles';
import { useTheme } from '@/theme';

import { useBranches, useMerchant, usePermissions } from '../me/hooks';
import { KybBanner, NotificationsBell } from './shared';

type Item = { icon: IconName; tone: Tone; title: string; subtitle: string; href: Href; perm: Permission | Permission[] };

export const KYB_TONE = { UNVERIFIED: 'neutral', UNDER_REVIEW: 'checking', VERIFIED: 'success', RESTRICTED: 'pending', SUSPENDED: 'danger' } as const;
export const KYB_ICON = { UNVERIFIED: 'shield-outline', UNDER_REVIEW: 'hourglass-outline', VERIFIED: 'shield-checkmark', RESTRICTED: 'warning-outline', SUSPENDED: 'ban-outline' } as const;

export function BusinessHubScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space, layout } = useTheme();
  const merchant = useMerchant();
  const perms = usePermissions();
  const branches = useBranches();
  const m = merchant.data;

  const sections: { title: string; items: Item[] }[] = [
    {
      title: t('business.operations'),
      items: [
        { icon: 'storefront-outline', tone: 'primary', title: t('business.branches'), subtitle: t('branches.count', { count: branches.data?.length ?? 0 }), href: '/branches', perm: ['MANAGE_BRANCHES', 'VIEW_ALL_TRANSACTIONS', 'VIEW_BRANCH_TRANSACTIONS'] },
        { icon: 'people-outline', tone: 'primary', title: t('business.team'), subtitle: t('business.teamSub'), href: '/team', perm: 'MANAGE_TEAM' },
        { icon: 'phone-portrait-outline', tone: 'primary', title: t('business.devices'), subtitle: t('business.devicesSub'), href: '/devices', perm: 'MANAGE_DEVICES' },
        { icon: 'link-outline', tone: 'primary', title: t('business.links'), subtitle: t('business.linksSub'), href: '/links', perm: 'MANAGE_PAYMENT_LINKS' },
        { icon: 'qr-code-outline', tone: 'primary', title: t('business.counterQr'), subtitle: t('business.counterQrSub'), href: '/qr', perm: 'ACCEPT_PAYMENTS' },
      ],
    },
    {
      title: t('business.money'),
      items: [
        { icon: 'business-outline', tone: 'success', title: t('business.settlements'), subtitle: t('business.settlementsSub'), href: '/settlements', perm: 'VIEW_SETTLEMENTS' },
        { icon: 'git-compare-outline', tone: 'success', title: t('business.recon'), subtitle: t('business.reconSub'), href: '/reconciliation', perm: 'RECONCILE' },
        { icon: 'bar-chart-outline', tone: 'success', title: t('business.reports'), subtitle: t('business.reportsSub'), href: '/reports', perm: 'VIEW_REPORTS' },
      ],
    },
    {
      title: t('business.account'),
      items: [
        { icon: 'id-card-outline', tone: 'neutral', title: t('business.profile'), subtitle: t('business.profileSub'), href: '/business-profile', perm: 'MANAGE_BUSINESS' },
        { icon: 'shield-checkmark-outline', tone: 'neutral', title: t('business.verification'), subtitle: m ? t(`kyb.status.${m.kybStatus}`) : '', href: '/verification', perm: 'MANAGE_BUSINESS' },
        { icon: 'wallet-outline', tone: 'neutral', title: t('business.methods'), subtitle: t('business.methodsSub'), href: '/payment-methods', perm: ['MANAGE_BUSINESS', 'MANAGE_BRANCHES'] },
      ],
    },
  ];
  const allowed = (p: Item['perm']) => (Array.isArray(p) ? p.some((x) => perms.can(x)) : perms.can(p));
  const visible = sections.map((s) => ({ ...s, items: s.items.filter((i) => allowed(i.perm)) })).filter((s) => s.items.length > 0);

  return (
    <Screen width="wide" eyebrow={t('business.eyebrow')} title={t('business.title')} headerRight={<NotificationsBell />} onRefresh={() => void merchant.refetch()}>
      {merchant.isPending ? (
        <LoadingRows rows={3} />
      ) : merchant.isError || !m ? (
        <ErrorState onRetry={() => void merchant.refetch()} />
      ) : (
        <>
          <Reveal>
            <HeroSurface>
              <View style={{ gap: space[2] }}>
                <AppText variant="heading" color="onHero">
                  {m.tradingName}
                </AppText>
                <AppText variant="meta" color="onHeroMuted">
                  {[m.legalName !== m.tradingName ? m.legalName : null, `${m.city}, ${t(`phone.countries.${m.country}`)}`].filter(Boolean).join(' · ')}
                </AppText>
                <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap', marginTop: space[1] }}>
                  <Pill label={t(`kyb.status.${m.kybStatus}`)} tone={KYB_TONE[m.kybStatus]} icon={KYB_ICON[m.kybStatus]} />
                  <Pill label={t(`business.category.${m.category}`)} tone="neutral" icon="pricetag-outline" />
                </View>
              </View>
            </HeroSurface>
          </Reveal>
          <KybBanner merchant={m} />
          <Grid minItemWidth={400} maxColumns={2} gap={layout.sectionGap}>
          {visible.map((s, si) => (
            <Reveal key={s.title} index={si + 1} style={{ flexGrow: 1 }}>
              <Section title={s.title}>
                <Card padded={false} style={{ flexGrow: 1 }}>
                  {s.items.map((i, ii) => (
                    <View key={i.title}>
                      {ii > 0 ? <Divider inset={space[4]} /> : null}
                      <ListRow leading={<IconBadge icon={i.icon} tone={i.tone} />} title={i.title} subtitle={i.subtitle} chevron onPress={() => router.push(i.href)} />
                    </View>
                  ))}
                </Card>
              </Section>
            </Reveal>
          ))}
          </Grid>
          {visible.length === 0 ? <AppText color="muted">{t('business.nothing')}</AppText> : null}
        </>
      )}
    </Screen>
  );
}
