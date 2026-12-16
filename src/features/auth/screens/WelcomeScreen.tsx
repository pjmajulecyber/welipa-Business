import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import { IS_MOCK } from '@/api/config';
import { AppText, Banner, BrandMark, Button, HeroSurface, Icon, Reveal, Screen, type IconName } from '@/components';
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
        <HeroSurface style={{ marginTop: space[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <BrandMark size={44} />
            <View style={{ flex: 1 }}>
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
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space[3], paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.12)' }}>
                <Icon name={icon} size={16} color="onHero" />
                <AppText variant="meta" weight="semibold" color="onHero">
                  {t(key as 'methods.QR')}
                </AppText>
              </View>
            ))}
          </View>
        </HeroSurface>
      </Reveal>
      <View style={{ gap: space[2] }}>
        {points.map(([icon, text], i) => (
          <Reveal key={icon} index={i + 1}>
            <View style={{ flexDirection: 'row', gap: space[3], alignItems: 'center', padding: space[3], borderRadius: radius.surface, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
              <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={icon} size={20} color="primary" />
              </View>
              <AppText style={{ flex: 1 }}>{text}</AppText>
            </View>
          </Reveal>
        ))}
      </View>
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
