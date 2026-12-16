import { Redirect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { AppText, BrandMark, ConfirmDialog, PasscodeDots, PasscodePad, Screen } from '@/components';
import { authenticateBiometric, biometricsAvailable } from '@/lib/biometrics';
import { PASSCODE_LENGTH } from '@/lib/passcode';
import { useNow } from '@/lib/useNow';
import { usePrefs } from '@/state/prefs';
import { useTheme } from '@/theme';

import { useSession } from '../session';

export function UnlockScreen() {
  const { t } = useTranslation();
  const { space, touch } = useTheme();
  const unlock = useSession((s) => s.unlock);
  const unlockBio = useSession((s) => s.unlockWithBiometrics);
  const signOut = useSession((s) => s.signOut);
  const lockedUntil = useSession((s) => s.lockedUntil);
  const bioEnabled = usePrefs((s) => s.biometricsEnabled);
  const [bioReady, setBioReady] = useState(false);
  const [entry, setEntry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const now = useNow(5000);

  const tryBio = useCallback(async () => {
    if (await authenticateBiometric(t('passcode.biometricPrompt'), t('common.cancel'))) unlockBio();
  }, [t, unlockBio]);

  useEffect(() => {
    if (!bioEnabled) return;
    void biometricsAvailable().then((ok) => {
      setBioReady(ok);
      if (ok) void tryBio();
    });
  }, [bioEnabled, tryBio]);

  if (lockedUntil && lockedUntil > now) return <Redirect href="/locked" />;

  const onDigit = async (d: string) => {
    if (busy) return;
    const next = (entry + d).slice(0, PASSCODE_LENGTH);
    setEntry(next);
    if (next.length < PASSCODE_LENGTH) return;
    setBusy(true);
    const res = await unlock(next);
    setBusy(false);
    setEntry('');
    if (!res.ok) setError(t('passcode.wrong', { count: res.remaining }));
  };

  return (
    <Screen hideOffline>
      <View style={{ alignItems: 'center', gap: space[3], paddingTop: space[4] }}>
        <BrandMark size={56} />
        <AppText variant="heading" align="center" accessibilityRole="header">
          {t('passcode.unlockTitle')}
        </AppText>
      </View>
      <PasscodeDots length={PASSCODE_LENGTH} filled={entry.length} error={!!error} />
      {error ? (
        <AppText color="danger" align="center" accessibilityLiveRegion="assertive">
          {error}
        </AppText>
      ) : null}
      <PasscodePad
        disabled={busy}
        onDigit={(d) => void onDigit(d)}
        onDelete={() => setEntry((e) => e.slice(0, -1))}
        extra={bioReady ? { icon: 'finger-print', label: t('passcode.useBiometrics'), onPress: () => void tryBio() } : undefined}
      />
      <Pressable accessibilityRole="button" onPress={() => setForgot(true)} style={{ minHeight: touch, justifyContent: 'center', alignItems: 'center' }}>
        <AppText weight="semibold" color="primary">
          {t('passcode.forgot')}
        </AppText>
      </Pressable>
      <ConfirmDialog
        visible={forgot}
        title={t('passcode.forgotTitle')}
        body={t('passcode.forgotBody')}
        confirmLabel={t('passcode.forgotConfirm')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setForgot(false)}
        onConfirm={() => {
          setForgot(false);
          void signOut('recovery');
        }}
      />
    </Screen>
  );
}
