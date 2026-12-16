import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Button, Icon, Screen } from '@/components';
import { useTheme } from '@/theme';

import { useSession } from '../session';

export function SessionExpiredScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const router = useRouter();
  const clearReason = useSession((s) => s.clearReason);
  return (
    <Screen
      title={t('expired.title')}
      footer={
        <Button
          label={t('expired.signIn')}
          onPress={() => {
            clearReason();
            router.replace({ pathname: '/phone', params: { mode: 'login' } });
          }}
        />
      }>
      <View style={{ alignItems: 'center', paddingVertical: space[4] }}>
        <Icon name="time-outline" size={56} color="checking" />
      </View>
      <AppText>{t('expired.body')}</AppText>
    </Screen>
  );
}
