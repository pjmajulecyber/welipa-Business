import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import { IS_MOCK } from '@/api/config';
import { AppText, Banner, Button, OtpInput, Screen } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { formatE164 } from '@/lib/phone';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

import { useSession } from '../session';


export function OtpScreen() {
  const { t } = useTranslation();
  const { space, touch } = useTheme();
  const router = useRouter();
  const api = useApi();
  const flow = useSession((s) => s.flow);
  const signedIn = useSession((s) => s.signedIn);
  const updateChallenge = useSession((s) => s.updateChallenge);
  const [code, setCode] = useState('');
  const [resent, setResent] = useState(false);
  const now = useNow();
  const left = flow ? Math.max(0, Math.ceil((flow.issuedAt + flow.challenge.resendAfterSeconds * 1000 - now) / 1000)) : 0;

  const verify = useMutation({
    mutationFn: (c: string) => api.verifyPhone({ challengeId: flow?.challenge.challengeId ?? '', code: c }),
    onSuccess: (res) => signedIn(res.tokens),
    onError: () => setCode(''),
  });
  const resend = useMutation({
    mutationFn: async () => {
      if (!flow) throw new Error('no flow');
      if (flow.mode === 'login') return api.login({ phone: flow.phone, deviceId: 'this-device' });
      if (flow.mode === 'recovery') return api.startRecovery({ phone: flow.phone });
      return api.register({ phone: flow.phone, language: 'en' });
    },
    onSuccess: (ch) => {
      updateChallenge(ch);
      setResent(true);
      verify.reset();
    },
  });

  const length = flow?.challenge.codeLength ?? 6;
  useEffect(() => {
    if (code.length === length && !verify.isPending) verify.mutate(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, length]);

  if (!flow) return <Redirect href="/welcome" />;

  return (
    <Screen
      title={t('otp.title')}
      back
      footer={<Button label={t('otp.verify')} disabled={code.length !== length} loading={verify.isPending} onPress={() => verify.mutate(code)} />}>
      <AppText color="muted">{t('otp.subtitle', { length, phone: formatE164(flow.phone) })}</AppText>
      <OtpInput label={t('otp.label')} value={code} onChange={setCode} length={length} error={verify.isError} />
      {IS_MOCK ? (
        <AppText variant="meta" color="pending" align="center">
          {t('otp.demoHint')}
        </AppText>
      ) : null}
      {verify.isError ? <Banner tone="danger" body={errorMessage(verify.error, t)} /> : resent ? <Banner tone="success" body={t('otp.resent')} /> : null}
      {resend.isError ? <Banner tone="danger" body={errorMessage(resend.error, t)} /> : null}
      <View style={{ gap: space[2], alignItems: 'center' }}>
        {left > 0 ? (
          <AppText color="muted" accessibilityLiveRegion="polite">
            {t('otp.resendIn', { seconds: left })}
          </AppText>
        ) : (
          <Button variant="ghost" block={false} label={t('otp.resend')} loading={resend.isPending} onPress={() => resend.mutate()} />
        )}
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={{ minHeight: touch, justifyContent: 'center' }}>
          <AppText weight="semibold" color="primary">
            {t('otp.changeNumber')}
          </AppText>
        </Pressable>
      </View>
    </Screen>
  );
}
