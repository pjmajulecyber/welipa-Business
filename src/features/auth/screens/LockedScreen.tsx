import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Button, Icon, Screen } from '@/components';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

import { useSession } from '../session';

function mmss(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function LockedScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const router = useRouter();
  const lockedUntil = useSession((s) => s.lockedUntil);
  const signOut = useSession((s) => s.signOut);
  const now = useNow();
  if (!lockedUntil) return <Redirect href="/unlock" />;
  const left = lockedUntil - now;
  const ready = left <= 0;

  return (
    <Screen
      title={t('locked.title')}
      hideOffline
      footer={
        <>
          <Button
            label={t('locked.tryAgain')}
            disabled={!ready}
            onPress={() => {
              useSession.setState({ lockedUntil: null });
              router.replace('/unlock');
            }}
          />
          <Button variant="secondary" label={t('locked.recover')} onPress={() => void signOut('recovery')} />
        </>
      }>
      <View style={{ alignItems: 'center', paddingVertical: space[4] }}>
        <Icon name="lock-closed" size={56} color="danger" />
      </View>
      <AppText>{t('locked.body')}</AppText>
      <AppText weight="semibold" accessibilityLiveRegion="polite">
        {ready ? t('locked.ready') : t('locked.wait', { time: mmss(left) })}
      </AppText>
    </Screen>
  );
}
