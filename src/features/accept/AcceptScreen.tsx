import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { isApiError } from '@/api/errors';
import type { PaymentMethod } from '@/api/schemas';
import { AmountPad, AppText, Banner, Button, Card, Chip, Divider, IconBadge, ListRow, Pill, Reveal, Screen, TextField } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { compare, formatMoney, toAmountString } from '@/lib/money';
import { formatE164, normalizePhone } from '@/lib/phone';
import { noBreak } from '@/lib/text';
import { useTheme } from '@/theme';

import { useActiveBranch, useCapabilities, useMerchant } from '../me/hooks';
import { useCreatePayment, useIdempotencyKey } from '../payments/hooks';
import { METHOD_ICON } from '../payments/names';
import { availabilityOf, METHOD_ORDER, reasonText } from './availability';

type Step = 'amount' | 'method' | 'mobile' | 'qr';

const QR_EXPIRY = [
  { seconds: 300, key: 'accept.qr5' },
  { seconds: 900, key: 'accept.qr15' },
  { seconds: 3600, key: 'accept.qr60' },
] as const;

/**
 * Universal Accept Payment: amount first, then any method that is enabled for this merchant,
 * branch and device. Every method goes through the same Payment Engine request.
 */
export function AcceptScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space, colors, radius } = useTheme();
  const params = useLocalSearchParams<{ method?: string; amount?: string }>();
  const preset = METHOD_ORDER.includes(params.method as PaymentMethod) ? (params.method as PaymentMethod) : null;
  const merchant = useMerchant();
  const active = useActiveBranch();
  const caps = useCapabilities(active.id);
  const currency = caps.data?.currency ?? merchant.data?.currency ?? 'KES';

  const [digits, setDigits] = useState(params.amount && /^\d+$/.test(params.amount) ? params.amount : '');
  const [step, setStep] = useState<Step>('amount');
  const [note, setNote] = useState('');
  const [providerId, setProviderId] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [qrExpiry, setQrExpiry] = useState<number>(300);
  const create = useCreatePayment();

  const amount = digits || '0';
  const limits = caps.data?.limits;
  const tooSmall = limits ? compare(amount, limits.minAmount) < 0 : digits === '';
  const tooLarge = limits ? compare(amount, limits.maxAmount) > 0 : false;
  const amountError = digits && tooSmall ? t('accept.min', { amount: formatMoney(limits?.minAmount ?? '0', currency) }) : tooLarge ? t('accept.max', { amount: formatMoney(limits?.maxAmount ?? '0', currency) }) : null;

  const mm = availabilityOf(caps.data, 'MOBILE_MONEY');
  const mmProviders = (mm?.providers ?? []).filter((p) => p.id !== 'acq-demo');
  const chosenProvider = providerId ?? mmProviders.find((p) => p.available)?.id ?? null;
  const e164 = normalizePhone(phone, 'KE');
  const fingerprint = JSON.stringify([step, amount, currency, active.id, note.trim(), chosenProvider, e164, qrExpiry]);
  const idemKey = useIdempotencyKey(fingerprint);

  const uncertain = create.isError && isApiError(create.error) && (create.error.code === 'TIMEOUT' || create.error.code === 'OFFLINE' || create.error.code === 'SERVER_ERROR');

  const choose = (m: PaymentMethod) => {
    create.reset();
    if (m === 'MOBILE_MONEY') setStep('mobile');
    else if (m === 'QR') setStep('qr');
    else if (m === 'CARD_SOFTPOS') router.push({ pathname: '/accept/card', params: { amount: toAmountString(amount, currency), note: note.trim() } });
    else router.push({ pathname: '/links/new', params: { amount: toAmountString(amount, currency), description: note.trim() } });
  };

  const continueFromAmount = () => {
    if (preset) {
      const a = availabilityOf(caps.data, preset);
      // Tap to Pay always opens its own screen: it explains why it is unavailable and offers the demo.
      if (a?.available || preset === 'CARD_SOFTPOS') return choose(preset);
    }
    setStep('method');
  };

  const submit = async () => {
    if (!active.id) return;
    const base = { amount: toAmountString(amount, currency), currency, branchId: active.id, description: note.trim() || null };
    if (step === 'mobile') {
      if (!e164) return setPhoneError(t('errors.INVALID_PHONE'));
      if (!chosenProvider) return;
      setPhoneError(null);
      const p = await create.mutateAsync({ req: { method: 'MOBILE_MONEY', providerId: chosenProvider, customerPhone: e164, ...base }, key: idemKey }).catch(() => null);
      if (p) router.replace(`/payment/${p.id}`);
    } else if (step === 'qr') {
      const p = await create.mutateAsync({ req: { method: 'QR', expiresInSeconds: qrExpiry, ...base }, key: idemKey }).catch(() => null);
      if (p) router.replace(`/payment/${p.id}`);
    }
  };

  const back = step === 'amount' ? true : () => setStep(step === 'method' ? 'amount' : 'method');
  const AmountHeader = (
    <View style={{ alignItems: 'center', gap: space[1], paddingVertical: step === 'amount' ? space[4] : space[2] }}>
      <AppText variant="meta" weight="semibold" color="muted">
        {active.branch ? t('accept.at', { branch: active.branch.name }) : t('accept.amount')}
      </AppText>
      <AppText
        variant="display"
        tabular
        accessibilityLiveRegion="polite"
        style={{ fontSize: step === 'amount' ? 44 : 32, lineHeight: step === 'amount' ? 54 : 40, color: digits ? colors.ink : colors.muted }}>
        {formatMoney(amount, currency)}
      </AppText>
      {note && step !== 'amount' ? (
        <AppText variant="meta" color="muted">
          {note}
        </AppText>
      ) : null}
    </View>
  );

  if (step === 'amount') {
    return (
      <Screen title={t('actions.accept')} back={back} hideOffline footer={<Button label={t('common.continue')} icon="arrow-forward" disabled={!digits || tooSmall || tooLarge || !active.id} onPress={continueFromAmount} />}>
        {AmountHeader}
        {amountError ? <Banner tone="danger" body={amountError} /> : null}
        {!active.id ? <Banner tone="pending" body={t('accept.noBranch')} /> : null}
        <AmountPad value={digits} onChange={setDigits} currency={currency} deleteLabel={t('accept.delete')} />
        <TextField label={t('accept.note')} placeholder={t('accept.notePlaceholder')} value={note} onChangeText={setNote} maxLength={140} returnKeyType="done" />
      </Screen>
    );
  }

  if (step === 'method') {
    return (
      <Screen title={t('accept.howPay')} back={back}>
        {AmountHeader}
        <Card padded={false}>
          {METHOD_ORDER.map((m, i) => {
            const a = availabilityOf(caps.data, m);
            const reason = reasonText(a, t);
            // Tap to Pay stays tappable when unavailable: its screen explains why and offers the demo.
            const openable = !!a?.available || m === 'CARD_SOFTPOS';
            return (
              <Reveal key={m} index={i}>
                {i > 0 ? <Divider inset={space[4]} /> : null}
                <ListRow
                  leading={<IconBadge icon={METHOD_ICON[m]} tone={a?.available ? 'primary' : 'neutral'} size={44} />}
                  title={t(`methods.${m}`)}
                  subtitle={reason ?? t(`accept.how.${m}`)}
                  onPress={() => choose(m)}
                  disabled={!openable}
                  accessibilityHint={reason ?? undefined}
                  trailing={a?.available && a.sandbox ? <Pill label={t('common.demoData')} tone="pending" /> : undefined}
                  chevron={openable}
                />
              </Reveal>
            );
          })}
        </Card>
        <AppText variant="meta" color="muted" align="center">
          {t('accept.onlyEnabled')}
        </AppText>
      </Screen>
    );
  }

  const footer = (
    <Button
      label={uncertain ? t('accept.checkAgain') : step === 'mobile' ? t('accept.sendRequest') : t('accept.showQr')}
      icon={step === 'mobile' ? 'paper-plane-outline' : 'qr-code-outline'}
      loading={create.isPending}
      disabled={step === 'mobile' && (!chosenProvider || !phone)}
      onPress={() => void submit()}
    />
  );

  return (
    <Screen title={step === 'mobile' ? t('methods.MOBILE_MONEY') : t('accept.qrTitle')} back={back} footer={footer}>
      {AmountHeader}
      {step === 'mobile' ? (
        <>
          <View style={{ gap: space[2] }}>
            <AppText weight="semibold">{t('accept.provider')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              {mmProviders.map((p) => (
                <Chip key={p.id} label={noBreak(p.name)} selected={chosenProvider === p.id} onPress={() => p.available && setProviderId(p.id)} icon={p.available ? undefined : 'lock-closed-outline'} accessibilityLabel={p.available ? p.name : `${p.name}. ${p.note ?? t('payments.unavailable')}`} />
              ))}
            </View>
            {mmProviders.filter((p) => !p.available).map((p) => (
              <AppText key={p.id} variant="meta" color="muted">
                {noBreak(p.name)}: {p.note ?? t('payments.unavailable')}
              </AppText>
            ))}
          </View>
          <TextField
            label={t('accept.customerPhone')}
            prefix={<AppText color="muted">+254</AppText>}
            keyboardType="phone-pad"
            value={phone}
            onChangeText={(v) => {
              setPhone(v);
              setPhoneError(null);
            }}
            helper={e164 ? formatE164(e164) : t('phone.example', { example: '0712 345 678' })}
            error={phoneError}
            autoFocus
          />
          <View style={{ flexDirection: 'row', gap: space[3], padding: space[4], borderRadius: radius.surface, backgroundColor: colors.surfaceAlt }}>
            <IconBadge icon="shield-checkmark-outline" tone="primary" size={32} />
            <AppText variant="meta" style={{ flex: 1 }}>
              {t('accept.stkExplain')}
            </AppText>
          </View>
        </>
      ) : (
        <>
          <View style={{ gap: space[2] }}>
            <AppText weight="semibold">{t('accept.qrExpiry')}</AppText>
            <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
              {QR_EXPIRY.map((q) => (
                <Chip key={q.seconds} label={t(q.key)} selected={qrExpiry === q.seconds} onPress={() => setQrExpiry(q.seconds)} />
              ))}
            </View>
          </View>
          <Banner tone="info" icon="qr-code-outline" body={t('accept.qrExplain')} />
        </>
      )}
      {uncertain ? (
        <Banner tone="checking" title={t('accept.uncertainTitle')} body={t('accept.uncertainBody')} />
      ) : create.isError ? (
        <Banner tone="danger" body={errorMessage(create.error, t)} />
      ) : null}
    </Screen>
  );
}
