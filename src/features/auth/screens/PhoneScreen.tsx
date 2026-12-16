import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { z } from 'zod';

import { useApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { AppText, Banner, Button, Chip, Screen, TextField } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { COUNTRIES, DEFAULT_COUNTRY, normalizePhone, type CountryCode } from '@/lib/phone';
import { useTheme } from '@/theme';

import { useSession, type AuthMode } from '../session';

/** Kenya pilot: only Kenyan numbers can sign in. Add 'TZ' when Tanzania launches. */
const SIGN_IN_COUNTRIES: CountryCode[] = ['KE'];

export function PhoneScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const router = useRouter();
  const api = useApi();
  const params = useLocalSearchParams<{ mode?: string }>();
  const mode: AuthMode = params.mode === 'login' || params.mode === 'recovery' ? params.mode : 'register';
  const startFlow = useSession((s) => s.startFlow);
  const clearReason = useSession((s) => s.clearReason);
  const [country, setCountry] = useState<CountryCode>(DEFAULT_COUNTRY);
  const [notFound, setNotFound] = useState(false);

  const schema = z.object({
    phone: z.string().refine((v) => normalizePhone(v, country) !== null, { message: t('phone.invalid', { country: t(`phone.countries.${country}`) }) }),
  });
  const { control, handleSubmit, formState } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { phone: '' }, mode: 'onTouched' });

  const send = useMutation({
    mutationFn: async (phone: string) => {
      if (mode === 'login') return api.login({ phone, deviceId: 'this-device' });
      if (mode === 'recovery') return api.startRecovery({ phone });
      return api.register({ phone, language: 'en' });
    },
  });

  const onSubmit = handleSubmit(async ({ phone }) => {
    const e164 = normalizePhone(phone, country);
    if (!e164) return;
    setNotFound(false);
    try {
      const challenge = await send.mutateAsync(e164);
      clearReason();
      startFlow(mode, e164, challenge);
      router.push('/otp');
    } catch (e) {
      if (isApiError(e) && e.code === 'NOT_FOUND' && mode === 'login') setNotFound(true);
    }
  });

  const title = mode === 'login' ? t('phone.titleLogin') : mode === 'recovery' ? t('phone.titleRecovery') : t('phone.titleRegister');
  const info = COUNTRIES[country];

  return (
    <Screen title={title} back={mode === 'recovery' ? () => (clearReason(), router.replace('/welcome')) : true} footer={<Button label={t('phone.send')} loading={send.isPending} onPress={() => void onSubmit()} />}>
      <AppText color="muted">{mode === 'recovery' ? t('phone.subtitleRecovery') : t('phone.subtitle')}</AppText>
      <View style={{ gap: space[2], display: SIGN_IN_COUNTRIES.length > 1 ? 'flex' : 'none' }}>
        <AppText weight="semibold">{t('phone.country')}</AppText>
        <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
          {SIGN_IN_COUNTRIES.map((c) => (
            <Chip key={c} label={`${t(`phone.countries.${c}`)} ${COUNTRIES[c].dialCode}`} selected={country === c} onPress={() => setCountry(c)} />
          ))}
        </View>
      </View>
      <Controller
        control={control}
        name="phone"
        render={({ field }) => (
          <TextField
            label={t('phone.label')}
            prefix={<AppText color="muted">{info.dialCode}</AppText>}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            onSubmitEditing={() => void onSubmit()}
            helper={t('phone.example', { example: info.example })}
            error={formState.errors.phone?.message}
            autoFocus
          />
        )}
      />
      {notFound ? (
        <Banner
          tone="neutral"
          body={t('phone.noAccount')}
          action={<Button variant="ghost" block={false} compact label={t('phone.createInstead')} onPress={() => router.setParams({ mode: 'register' })} />}
        />
      ) : send.isError ? (
        <Banner tone="danger" body={errorMessage(send.error, t)} />
      ) : null}
    </Screen>
  );
}
