import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Banner, PasscodeDots, PasscodePad, Screen } from '@/components';
import { biometricsAvailable } from '@/lib/biometrics';
import { isWeakPasscode, PASSCODE_LENGTH } from '@/lib/passcode';
import { useTheme } from '@/theme';

import { useSession } from '../session';

/** Sets the Welipa passcode. Clearly not a provider PIN. */
export function PasscodeSetupScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const router = useRouter();
  const setPasscode = useSession((s) => s.setPasscode);
  const finishSetup = useSession((s) => s.finishSetup);
  const [first, setFirst] = useState<string | null>(null);
  const [entry, setEntry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const complete = async (code: string) => {
    if (first === null) {
      if (isWeakPasscode(code)) {
        setError(t('passcode.weak'));
        setEntry('');
        return;
      }
      setFirst(code);
      setEntry('');
      setError(null);
      return;
    }
    if (code !== first) {
      setError(t('passcode.mismatch'));
      setFirst(null);
      setEntry('');
      return;
    }
    setBusy(true);
    await setPasscode(code);
    if (await biometricsAvailable()) router.replace('/biometrics');
    else finishSetup();
  };

  const onDigit = (d: string) => {
    if (busy) return;
    const next = (entry + d).slice(0, PASSCODE_LENGTH);
    setEntry(next);
    if (next.length === PASSCODE_LENGTH) void complete(next);
  };

  return (
    <Screen title={first === null ? t('passcode.createTitle') : t('passcode.confirmTitle')} hideOffline>
      <AppText>{first === null ? t('passcode.createBody') : t('passcode.confirmBody')}</AppText>
      <Banner tone="pending" icon="warning-outline" body={t('passcode.notPin')} />
      <View style={{ gap: space[2] }}>
        <PasscodeDots length={PASSCODE_LENGTH} filled={entry.length} error={!!error} />
        {error ? (
          <AppText color="danger" align="center" accessibilityLiveRegion="assertive">
            {error}
          </AppText>
        ) : null}
        <PasscodePad disabled={busy} onDigit={onDigit} onDelete={() => setEntry((e) => e.slice(0, -1))} />
      </View>
    </Screen>
  );
}
