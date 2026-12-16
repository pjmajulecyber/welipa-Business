import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import { AppText, Banner, Button, Card, IconBadge, ListRow, LoadingRows, Pill, Reveal, Screen } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { formatMoney } from '@/lib/money';
import { softPos } from '@/softpos';
import { useTheme } from '@/theme';

import { useActiveBranch, useCapabilities, useMe, useMerchant } from '../me/hooks';
import { useCreatePayment, useIdempotencyKey, useSubmitSoftPos } from '../payments/hooks';
import { qk } from '../queryKeys';
import { availabilityOf, reasonText } from './availability';
import { ContactlessIllustration } from './ContactlessIllustration';

type Phase = 'confirm' | 'tapping' | 'submitting';

/**
 * Tap to Pay. The certified SoftPOS SDK reads the card in its own secure UI; this screen only
 * prepares the payment, hands over the session and passes the SDK's opaque result to the backend.
 */
export function TapToPayScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const api = useApi();
  const qc = useQueryClient();
  const { space } = useTheme();
  const params = useLocalSearchParams<{ amount?: string; note?: string }>();
  const amount = params.amount && /^\d+(\.\d+)?$/.test(params.amount) ? params.amount : '0';
  const merchant = useMerchant();
  const me = useMe();
  const active = useActiveBranch();
  const caps = useCapabilities(active.id);
  const currency = caps.data?.currency ?? merchant.data?.currency ?? 'KES';
  const card = availabilityOf(caps.data, 'CARD_SOFTPOS');
  const local = useQuery({ queryKey: ['softpos-eligibility'], queryFn: () => softPos.checkEligibility(), staleTime: 60_000 });
  const devices = useQuery({ queryKey: qk.devices, queryFn: () => api.listDevices() });
  const thisDevice = devices.data?.find((d) => d.id === me.data?.deviceId);
  const [phase, setPhase] = useState<Phase>('confirm');
  const [tapError, setTapError] = useState<string | null>(null);
  const create = useCreatePayment();
  const submit = useSubmitSoftPos();
  const key = useIdempotencyKey(`card|${amount}|${active.id}|${params.note ?? ''}`);

  const activate = useMutation({
    mutationFn: async () => {
      if (!me.data) throw new Error('no device');
      const attestation = await softPos.attest();
      return api.activateSoftPos(me.data.deviceId, attestation);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.devices });
      void qc.invalidateQueries({ queryKey: ['capabilities'] });
    },
  });

  const start = async () => {
    if (!active.id) return;
    setTapError(null);
    const p = await create.mutateAsync({ req: { method: 'CARD_SOFTPOS', amount, currency, branchId: active.id, description: params.note || null }, key }).catch(() => null);
    if (!p?.softposSession) {
      if (p) router.replace(`/payment/${p.id}`);
      return;
    }
    setPhase('tapping');
    const outcome = await softPos.startTap({ softposSession: p.softposSession, amount, currency });
    if (outcome.kind !== 'card_read') {
      setPhase('confirm');
      setTapError(outcome.kind === 'cancelled' ? t('tap.cancelled') : outcome.kind === 'timeout' ? t('tap.timeout') : t('tap.sdkError'));
      return;
    }
    setPhase('submitting');
    await submit.mutateAsync({ id: p.id, arg: outcome.sdkResultToken }).catch(() => null);
    router.replace(`/payment/${p.id}`);
  };

  const loading = caps.isPending || local.isPending || devices.isPending;
  const localBlocked = local.data && !local.data.eligible ? local.data.reason : null;
  const needsActivation = card?.reason === 'DEVICE_NOT_ELIGIBLE' && thisDevice && (thisDevice.softpos === 'ELIGIBLE' || thisDevice.softpos === 'PENDING_ACTIVATION');
  const blocked = localBlocked || (!card?.available && !needsActivation);
  // The simulated SDK never charges anything: instead of a pretend card payment, offer the
  // separate Tap to Pay demo, whose results are kept apart from real payments.
  const demoOnly = softPos.simulated;
  const openDemo = () => router.replace({ pathname: '/tap-demo', params: { amount: amount.split('.')[0] } });

  return (
    <Screen
      title={t('methods.CARD_SOFTPOS')}
      back={phase === 'confirm'}
      hideOffline={phase !== 'confirm'}
      footer={
        demoOnly || (!loading && blocked) ? (
          <Button label={t('tapDemo.start')} icon="flask-outline" variant={demoOnly ? 'primary' : 'secondary'} onPress={openDemo} />
        ) : loading ? undefined : needsActivation ? (
          <Button label={t('tap.activate')} icon="shield-checkmark-outline" loading={activate.isPending} onPress={() => activate.mutate()} />
        ) : phase === 'confirm' ? (
          <Button label={t('tap.confirm', { amount: formatMoney(amount, currency) })} icon="card-outline" loading={create.isPending} onPress={() => void start()} />
        ) : undefined
      }>
      <View style={{ alignItems: 'center', gap: space[1], paddingTop: space[2] }}>
        <AppText variant="meta" weight="semibold" color="muted">
          {t('tap.amountLabel')}
        </AppText>
        <AppText variant="display" tabular style={{ fontSize: 40, lineHeight: 50 }}>
          {formatMoney(amount, currency)}
        </AppText>
      </View>

      {demoOnly ? (
        <>
          <View style={{ alignItems: 'center', gap: space[3] }}>
            <ContactlessIllustration />
            <Pill label={t('tapDemo.badge')} tone="pending" icon="flask-outline" />
          </View>
          <Banner tone="neutral" icon="information-circle-outline" title={t('tap.unavailableTitle')} body={`${localBlocked ? `${t(`tap.local.${localBlocked}`)} ` : ''}${t('tapDemo.notLive')}`} />
          <Card padded={false}>
            <ListRow leading={<IconBadge icon="qr-code-outline" />} title={t('tap.useQr')} onPress={() => router.replace({ pathname: '/accept', params: { amount: amount.split('.')[0], method: 'QR' } })} chevron />
            <ListRow leading={<IconBadge icon="phone-portrait-outline" />} title={t('tap.useMobile')} onPress={() => router.replace({ pathname: '/accept', params: { amount: amount.split('.')[0], method: 'MOBILE_MONEY' } })} chevron />
          </Card>
        </>
      ) : loading ? (
        <LoadingRows rows={2} />
      ) : localBlocked || blocked ? (
        <Reveal>
          <Banner tone="neutral" icon="phone-portrait-outline" title={t('tap.unavailableTitle')} body={`${localBlocked ? t(`tap.local.${localBlocked}`) : (thisDevice?.softposReason ?? reasonText(card, t) ?? '')} ${t('tapDemo.notLive')}`} />
          <Card padded={false} style={{ marginTop: space[4] }}>
            <ListRow leading={<IconBadge icon="qr-code-outline" />} title={t('tap.useQr')} onPress={() => router.replace({ pathname: '/accept', params: { amount: amount.split('.')[0], method: 'QR' } })} chevron />
            <ListRow leading={<IconBadge icon="phone-portrait-outline" />} title={t('tap.useMobile')} onPress={() => router.replace({ pathname: '/accept', params: { amount: amount.split('.')[0], method: 'MOBILE_MONEY' } })} chevron />
          </Card>
        </Reveal>
      ) : needsActivation ? (
        <Reveal>
          <Card style={{ gap: space[3] }}>
            <IconBadge icon="shield-checkmark-outline" size={44} />
            <AppText variant="subheading">{t('tap.activateTitle')}</AppText>
            <AppText color="muted">{t('tap.activateBody')}</AppText>
          </Card>
          {activate.isError ? <Banner tone="danger" body={errorMessage(activate.error, t)} /> : null}
        </Reveal>
      ) : (
        <View style={{ alignItems: 'center', gap: space[4], paddingVertical: space[4] }}>
          <ContactlessIllustration waiting={phase === 'tapping'} />
          <AppText variant="heading" align="center" accessibilityLiveRegion="polite">
            {phase === 'tapping' ? t('tap.askTap') : phase === 'submitting' ? t('tap.authorising') : t('tap.ready')}
          </AppText>
          <AppText color="muted" align="center">
            {phase === 'confirm' ? t('tap.readyBody') : t('tap.noPin')}
          </AppText>
          {tapError ? <Banner tone="danger" body={tapError} /> : null}
          {create.isError ? <Banner tone="danger" body={errorMessage(create.error, t, 'money')} /> : null}
          <AppText variant="meta" color="muted" align="center">
            {t('tap.security')}
          </AppText>
        </View>
      )}
    </Screen>
  );
}
