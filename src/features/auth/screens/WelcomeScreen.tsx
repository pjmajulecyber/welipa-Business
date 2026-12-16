import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import { IS_MOCK } from '@/api/config';
import { AppText, Banner, BrandMark, Button, Grid, HeroSurface, Icon, IconBadge, Reveal, Screen, type IconName } from '@/components';
import { devSignInAsDemo } from '@/dev/devSignIn';
import { DEV_TOOLS_ENABLED } from '@/dev/flags';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { useSession } from '../session';

const METHODS: [IconName, string][] = [
  ['phone-portrait-outline', 'methods.MOBILE_MONEY'],
  ['card-outline', 'methods.CARD_SOFTPOS'],
  ['qr-code-outline', 'methods.QR'],
  ['link-outline', 'methods.PAYMENT_LINK'],
];

export function WelcomeScreen() {
  const { t } = useTranslation();
  const { space, colors, radius } = useTheme();
  const router = useRouter();
  const api = useApi();
  const reason = useSession((s) => s.signedOutReason);
  const [devBusy, setDevBusy] = useState(false);
  const [devError, setDevError] = useState<string | null>(null);

  if (reason === 'expired') return <Redirect href="/session-expired" />;
  if (reason === 'recovery') return <Redirect href={{ pathname: '/phone', params: { mode: 'recovery' } }} />;

  const points: [IconName, string][] = [
    ['flash-outline', t('welcome.point1')],
    ['shield-checkmark-outline', t('welcome.point2')],
    ['stats-chart-outline', t('welcome.point3')],
  ];

  return (
    <Screen
      hideOffline
      footer={
        <>
          <Button label={t('welcome.haveAccount')} onPress={() => router.push({ pathname: '/phone', params: { mode: 'login' } })} />
          <Button variant="secondary" label={t('welcome.getStarted')} onPress={() => router.push({ pathname: '/phone', params: { mode: 'register' } })} />
        </>
      }>
      <Reveal>
        <HeroSurface>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <BrandMark size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText variant="subheading" color="onHero" weight="bold">
                {t('common.appName')}
              </AppText>
              <AppText variant="meta" color="onHeroMuted">
                {t('welcome.pilot')}
              </AppText>
            </View>
          </View>
          <AppText variant="display" color="onHero" accessibilityRole="header">
            {t('welcome.tagline')}
          </AppText>
          <AppText color="onHeroMuted">{t('welcome.body')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {METHODS.map(([icon, key]) => (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space[3], paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.heroSoft }}>
                <Icon name={icon} size={16} color="onHero" />
                <AppText variant="meta" weight="semibold" color="onHero">
                  {t(key as 'methods.QR')}
                </AppText>
              </View>
            ))}
          </View>
        </HeroSurface>
      </Reveal>
      <Grid minItemWidth={200} maxColumns={3} gap={space[5]}>
        {points.map(([icon, text], i) => (
          <Reveal key={icon} index={i + 1}>
            <View style={{ flexDirection: 'row', gap: space[3], alignItems: 'flex-start' }}>
              <IconBadge icon={icon} tone="primary" size={36} />
              <AppText style={{ flex: 1, minWidth: 0 }}>{text}</AppText>
            </View>
          </Reveal>
        ))}
      </Grid>
      {DEV_TOOLS_ENABLED && IS_MOCK ? (
        <View style={{ gap: space[1] }} testID="dev-shortcuts">
          <Button
            variant="ghost"
            icon="flash-outline"
            label={t('welcome.devSkip')}
            loading={devBusy}
            onPress={async () => {
              setDevBusy(true);
              setDevError(null);
              try {
                await devSignInAsDemo(api);
              } catch (e) {
                setDevError(errorMessage(e, t));
              } finally {
                setDevBusy(false);
              }
            }}
          />
          <Button variant="ghost" icon="construct-outline" label={t('welcome.devTools')} onPress={() => router.push('/dev')} />
          {devError ? <Banner tone="danger" body={devError} /> : null}
        </View>
      ) : null}
    </Screen>
  );
}
