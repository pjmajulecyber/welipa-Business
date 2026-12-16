import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Banner, Button, Icon, Screen } from '@/components';
import { authenticateBiometric, biometricsAvailable } from '@/lib/biometrics';
import { hasPasscode } from '@/lib/passcode';
import { usePrefs } from '@/state/prefs';
import { useTheme } from '@/theme';

import { useSession } from '../session';

export function BiometricsScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const finishSetup = useSession((s) => s.finishSetup);
  const setEnabled = usePrefs((s) => s.setBiometricsEnabled);
  const [available, setAvailable] = useState<boolean | null>(null);

  const [passcodeSet, setPasscodeSet] = useState<boolean | null>(null);

  useEffect(() => {
    void biometricsAvailable().then(setAvailable);
    void hasPasscode().then(setPasscodeSet);
  }, []);

  // The passcode always comes first.
  if (passcodeSet === false) return <Redirect href="/passcode-setup" />;

  const enable = async () => {
    if (await authenticateBiometric(t('passcode.biometricPrompt'), t('common.cancel'))) {
      setEnabled(true);
      finishSetup();
    }
  };

  return (
    <Screen
      title={t('biometrics.title')}
      hideOffline
      footer={
        <>
          {available ? <Button label={t('biometrics.enable')} icon="finger-print" onPress={() => void enable()} /> : null}
          <Button
            variant={available ? 'secondary' : 'primary'}
            label={available ? t('common.notNow') : t('common.continue')}
            onPress={() => {
              setEnabled(false);
              finishSetup();
            }}
          />
        </>
      }>
      <View style={{ alignItems: 'center', paddingVertical: space[6] }}>
        <Icon name="finger-print" size={64} color="primary" />
      </View>
      <AppText>{t('biometrics.body')}</AppText>
      {available === false ? <Banner tone="neutral" body={t('biometrics.unavailable')} /> : null}
    </Screen>
  );
}
