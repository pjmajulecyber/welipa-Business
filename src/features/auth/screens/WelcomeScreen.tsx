import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import { IS_MOCK } from '@/api/config';
import { AppText, Banner, BrandMark, Button, Chip, Icon, Screen, type IconName } from '@/components';
import { devSignInAsDemo } from '@/dev/devSignIn';
import { DEV_TOOLS_ENABLED } from '@/dev/flags';
import i18n, { type Language } from '@/i18n';
import { errorMessage } from '@/lib/errorMessage';
import { usePrefs } from '@/state/prefs';
import { useTheme } from '@/theme';

import { useSession } from '../session';

export function WelcomeScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const router = useRouter();
  const api = useApi();
  const language = usePrefs((s) => s.language);
  const setLanguage = usePrefs((s) => s.setLanguage);
  const reason = useSession((s) => s.signedOutReason);
  const [devBusy, setDevBusy] = useState(false);
  const [devError, setDevError] = useState<string | null>(null);

  if (!language) return <Redirect href="/language" />;
  if (reason === 'expired') return <Redirect href="/session-expired" />;
  if (reason === 'recovery') return <Redirect href={{ pathname: '/phone', params: { mode: 'recovery' } }} />;

  const choose = (l: Language) => {
    setLanguage(l);
    void i18n.changeLanguage(l);
  };
  const points: [IconName, string][] = [
    ['business-outline', t('welcome.point1')],
    ['phone-portrait-outline', t('welcome.point2')],
    ['lock-closed-outline', t('welcome.point3')],
  ];

  return (
    <Screen
      hideOffline
      footer={
        <>
          <Button label={t('welcome.getStarted')} onPress={() => router.push({ pathname: '/phone', params: { mode: 'register' } })} />
          <Button variant="secondary" label={t('welcome.haveAccount')} onPress={() => router.push({ pathname: '/phone', params: { mode: 'login' } })} />
        </>
      }>
      <View style={{ alignItems: 'flex-start', gap: space[4], paddingTop: space[4] }}>
        <BrandMark size={72} />
        <View style={{ gap: space[2] }}>
          <AppText variant="display" accessibilityRole="header">
            {t('common.appName')}
          </AppText>
          <AppText variant="heading">{t('welcome.tagline')}</AppText>
          <AppText color="muted">{t('welcome.body')}</AppText>
        </View>
      </View>
      <View style={{ gap: space[4] }}>
        {points.map(([icon, text]) => (
          <View key={icon} style={{ flexDirection: 'row', gap: space[3], alignItems: 'flex-start' }}>
            <Icon name={icon} color="primary" />
            <AppText style={{ flex: 1 }}>{text}</AppText>
          </View>
        ))}
      </View>
      <View style={{ gap: space[2] }}>
        <AppText variant="meta" color="muted">
          {t('welcome.language')}
        </AppText>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Chip label={t('language.en')} selected={language === 'en'} onPress={() => choose('en')} />
          <Chip label={t('language.sw')} selected={language === 'sw'} onPress={() => choose('sw')} />
        </View>
      </View>
      {DEV_TOOLS_ENABLED && IS_MOCK ? (
        <View style={{ gap: space[2] }} testID="dev-shortcuts">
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
