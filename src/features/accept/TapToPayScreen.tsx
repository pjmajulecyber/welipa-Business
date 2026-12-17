import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, TextInput, View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import { AppText, Banner, Button, Card, DetailRow, Grid, Icon, IconBadge, IconButton, LoadingRows, Pill, Screen } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { formatMoney, toAmountString } from '@/lib/money';
import { softPos } from '@/softpos';
import { useTheme } from '@/theme';

import { employeeName, useActiveBranch, useCapabilities, useMe, useMerchant } from '../me/hooks';
import { useCreatePayment, useIdempotencyKey, useSubmitSoftPos } from '../payments/hooks';
import { qk } from '../queryKeys';
import { receiptDate, receiptTime } from '../receipt/model';
import { checkDemoAmount, DEMO_CURRENCY, DEMO_MAX, DEMO_MIN, DEMO_PROCESSING_MS, makeDemoTransaction, type DemoTransaction } from '../tapdemo/engine';
import { useTapDemo } from '../tapdemo/store';
import { availabilityOf, reasonText } from './availability';
import { ContactlessIcon, ContactlessIllustration } from './ContactlessIllustration';

/**
 * Real SDK phases (confirm → tapping → submitting) and demo phases (waiting → processing →
 * declined). A successful demo, like a verified real payment, continues on the dedicated
 * Payment Successful screen.
 */
type Phase = 'confirm' | 'tapping' | 'submitting' | 'demoWaiting' | 'demoProcessing' | 'demoDeclined';

/** Whole amounts from the keyboard, shown with thousands separators. */
function AmountField({ digits, onChange, currency, label, error }: { digits: string; onChange: (v: string) => void; currency: string; label: string; error: string | null }) {
  const { colors, radius, space, fonts } = useTheme();
  const [focused, setFocused] = useState(false);
  const shown = digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '';
  return (
    <Card style={{ gap: space[2] }}>
      <AppText color="muted">{label}</AppText>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[2],
          minHeight: 64,
          paddingHorizontal: space[4],
          borderRadius: radius.control,
          borderWidth: focused || error ? 2 : 1,
          borderColor: error ? colors.danger : focused ? colors.primary : colors.line,
          backgroundColor: colors.surfaceAlt,
        }}>
        <TextInput
          testID="tap-amount"
          accessibilityLabel={label}
          accessibilityHint={error ?? undefined}
          value={shown}
          onChangeText={(v) => onChange(v.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7))}
          keyboardType="number-pad"
          inputMode="numeric"
          placeholder="0"
          placeholderTextColor={colors.muted}
          maxFontSizeMultiplier={1.5}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[{ flex: 1, minWidth: 0, color: colors.ink, fontFamily: fonts.bold, fontSize: 32, lineHeight: 40, paddingVertical: space[2], fontVariant: ['tabular-nums'] }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
        />
        <View style={{ paddingHorizontal: space[3], paddingVertical: space[1], borderRadius: radius.pill, backgroundColor: colors.primarySoft }}>
          <AppText weight="semibold" color="primary">
            {currency}
          </AppText>
        </View>
      </View>
      {error ? (
        <AppText variant="meta" color="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </Card>
  );
}

/**
 * Tap to Pay. The certified SoftPOS SDK reads the card in its own secure UI; this screen only
 * prepares the payment, hands over the session and passes the SDK's opaque result to the backend.
 * When the SDK is simulated or Tap to Pay isn't live here, it runs a clearly labelled DEMO that
 * never calls the payment API, never reads a card and is kept apart from real payments.
 */
export function TapToPayScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const api = useApi();
  const qc = useQueryClient();
  const { space, colors, radius } = useTheme();
  const params = useLocalSearchParams<{ amount?: string; note?: string }>();
  const prefill = params.amount && /^\d+(\.\d+)?$/.test(params.amount) ? (params.amount.split('.')[0] ?? '').replace(/^0+/, '') : '';
  const [digits, setDigits] = useState(prefill);
  const [touched, setTouched] = useState(false);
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
  const [declined, setDeclined] = useState<DemoTransaction | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addDemo = useTapDemo((s) => s.add);
  const create = useCreatePayment();
  const submit = useSubmitSoftPos();
  const amount = digits ? toAmountString(digits, currency) : '0';
  const key = useIdempotencyKey(`card|${amount}|${active.id}|${params.note ?? ''}`);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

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

  const loading = caps.isPending || local.isPending || devices.isPending;
  const localBlocked = local.data && !local.data.eligible ? local.data.reason : null;
  const needsActivation = card?.reason === 'DEVICE_NOT_ELIGIBLE' && thisDevice && (thisDevice.softpos === 'ELIGIBLE' || thisDevice.softpos === 'PENDING_ACTIVATION');
  const blocked = !!localBlocked || (!card?.available && !needsActivation);
  // The simulated SDK never charges anything, and an unavailable device can't either: both get the
  // DEMO, whose results never reach the payment API or real sales.
  const demo = softPos.simulated || (!loading && blocked);
  const unavailableReason = localBlocked ? t(`tap.local.${localBlocked}`) : blocked ? (thisDevice?.softposReason ?? reasonText(card, t) ?? null) : null;

  const check = checkDemoAmount(digits);
  const amountError = !touched
    ? null
    : !digits
      ? t('tapDemo.enterAmount')
      : demo && !check.ok
        ? check.reason === 'max'
          ? t('tapDemo.max', { amount: formatMoney(DEMO_MAX, DEMO_CURRENCY) })
          : t('tapDemo.min', { amount: formatMoney(DEMO_MIN, DEMO_CURRENCY) })
        : null;

  /* ---------- Real SDK path (behaviour unchanged) ---------- */
  const start = async () => {
    setTouched(true);
    if (!active.id || !digits) return;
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

  /* ---------- Demo path (no API, no card) ---------- */
  const startDemo = () => {
    setTouched(true);
    if (!check.ok) return;
    setDeclined(null);
    setPhase('demoWaiting');
  };
  const simulate = (status: 'APPROVED' | 'DECLINED') => {
    if (!check.ok) return;
    setPhase('demoProcessing');
    timer.current = setTimeout(() => {
      const b = active.branch;
      const tx = makeDemoTransaction(check.amount, status, {
        merchantName: merchant.data?.tradingName ?? null,
        branchName: b?.name ?? null,
        location: b ? [b.address, b.city].filter(Boolean).join(', ') : (merchant.data?.city ?? null),
        phone: b?.phone ?? merchant.data?.contactPhone ?? null,
        cashierName: me.data ? employeeName(me.data.employee) || null : null,
      });
      addDemo(tx);
      if (status === 'APPROVED') {
        router.replace(`/payment-success/${tx.id}`);
      } else {
        setDeclined(tx);
        setPhase('demoDeclined');
      }
    }, DEMO_PROCESSING_MS);
  };

  const busy = phase === 'tapping' || phase === 'submitting' || phase === 'demoProcessing';
  const goBack = () => {
    if (phase === 'demoWaiting' || phase === 'demoDeclined') return setPhase('confirm');
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 56 }}>
      <View style={{ minWidth: 48, alignItems: 'flex-start' }}>{busy ? null : <IconButton icon="arrow-back" label={t('common.back')} onPress={goBack} />}</View>
      <AppText variant="title" align="center" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
        {t('methods.CARD_SOFTPOS')}
      </AppText>
      <View style={{ minWidth: 48, alignItems: 'flex-end', flexShrink: 0 }}>
        {demo ? (
          <View testID="demo-mode-label" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space[3], paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.primarySoft, flexShrink: 0 }}>
            <Icon name="flask-outline" size={14} color="primary" />
            <AppText variant="meta" weight="semibold" color="primary" allowFontScaling={false}>
              {t('tapDemo.modeShort')}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );

  /* ---------- Waiting / processing (demo and real) ---------- */
  if (phase !== 'confirm' && phase !== 'demoDeclined') {
    const waiting = phase === 'demoWaiting' || phase === 'tapping';
    const title = phase === 'demoWaiting' ? t('tapDemo.waitingTitle') : phase === 'tapping' ? t('tap.askTap') : phase === 'submitting' ? t('tap.authorising') : t('tapDemo.processing');
    const body = phase === 'demoWaiting' ? t('tapDemo.waitingBody') : phase === 'demoProcessing' ? t('tapDemo.processingBody') : t('tap.noPin');
    return (
      <Screen
        header={header}
        hideOffline
        footer={
          phase === 'demoWaiting' ? (
            <>
              <Button label={t('tapDemo.simulateTap')} icon="card-outline" onPress={() => simulate('APPROVED')} />
              <Button label={t('tapDemo.simulateDecline')} variant="secondary" onPress={() => simulate('DECLINED')} />
              <Button label={t('tapDemo.cancel')} variant="ghost" onPress={() => setPhase('confirm')} />
            </>
          ) : undefined
        }>
        <View style={{ alignItems: 'center', gap: space[1] }}>
          <AppText variant="meta" weight="semibold" color="muted">
            {t('tap.amountLabel')}
          </AppText>
          <AppText variant="display" tabular style={{ fontSize: 40, lineHeight: 50 }} testID="demo-amount">
            {formatMoney(amount, currency)}
          </AppText>
        </View>
        <View style={{ alignItems: 'center', gap: space[3] }}>
          <ContactlessIllustration waiting={waiting} badge={demo ? t('tapDemo.badgeShort') : undefined} />
          <AppText variant="heading" align="center" accessibilityLiveRegion="polite" testID="demo-phase">
            {title}
          </AppText>
          <AppText color="muted" align="center">
            {body}
          </AppText>
        </View>
        <AppText variant="meta" color="muted" align="center">
          {demo ? t('tapDemo.noCardRead') : t('tap.security')}
        </AppText>
      </Screen>
    );
  }

  /* ---------- Demo declined ---------- */
  if (phase === 'demoDeclined' && declined) {
    return (
      <Screen
        header={header}
        footer={
          <>
            <Button label={t('tapDemo.retry')} icon="refresh" onPress={() => setPhase('demoWaiting')} />
            <Button label={t('tapDemo.toDashboard')} variant="secondary" onPress={() => router.replace('/')} />
          </>
        }>
        <View style={{ alignItems: 'center', gap: space[3], paddingTop: space[2] }}>
          <Icon name="close-circle" size={80} color="danger" />
          <Pill label={t('tapDemo.badge')} tone="pending" icon="flask-outline" />
          <AppText variant="title" align="center" accessibilityRole="header" accessibilityLiveRegion="polite">
            {t('tapDemo.failedTitle')}
          </AppText>
          <AppText variant="display" tabular color="muted" style={{ fontSize: 32, lineHeight: 40, textDecorationLine: 'line-through' }}>
            {formatMoney(declined.amount, declined.currency)}
          </AppText>
        </View>
        <Banner tone="danger" body={t('tapDemo.failedBody')} />
        <Card style={{ gap: space[1] }}>
          <DetailRow label={t('success.reference')} value={declined.reference} />
          <DetailRow label={t('success.method')} value={t('tapDemo.method')} />
          <DetailRow label={t('success.dateTime')} value={`${receiptDate(declined.createdAt)} · ${receiptTime(declined.createdAt)}`} />
        </Card>
      </Screen>
    );
  }

  /* ---------- Entry: amount and start ---------- */
  const chip = { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space[3], paddingVertical: space[1], borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface } as const;
  return (
    <Screen header={header}>
      <View style={{ alignItems: 'center', gap: space[2] }}>
        <ContactlessIllustration badge={demo ? t('tapDemo.badgeShort') : undefined} size={240} />
        <AppText variant="display" align="center" style={{ fontSize: 34, lineHeight: 42 }}>
          {t('methods.CARD_SOFTPOS')}
        </AppText>
        <AppText variant="subheading" weight="regular" color="muted" align="center">
          {t('tap.subtitle')}
        </AppText>
      </View>

      {loading && !softPos.simulated ? (
        <LoadingRows rows={2} />
      ) : (
        <>
          {demo ? (
            <Banner tone="info" icon="information-circle" title={t('tapDemo.infoTitle')} body={`${t('tapDemo.infoBody')} ${unavailableReason ?? t('tapDemo.notLiveShort')}`} />
          ) : needsActivation ? (
            <Card style={{ gap: space[3] }}>
              <IconBadge icon="shield-checkmark-outline" size={44} />
              <AppText variant="subheading">{t('tap.activateTitle')}</AppText>
              <AppText color="muted">{t('tap.activateBody')}</AppText>
              {activate.isError ? <Banner tone="danger" body={errorMessage(activate.error, t)} /> : null}
            </Card>
          ) : null}

          <AmountField digits={digits} onChange={setDigits} currency={currency} label={t('tapDemo.amountLabel', { currency })} error={amountError} />

          {demo ? (
            <Button label={t('tapDemo.start')} icon="play" onPress={startDemo} />
          ) : needsActivation ? (
            <Button label={t('tap.activate')} icon="shield-checkmark-outline" loading={activate.isPending} onPress={() => activate.mutate()} />
          ) : (
            <Button label={digits ? t('tap.confirm', { amount: formatMoney(amount, currency) }) : t('tap.start')} icon="card-outline" loading={create.isPending} onPress={() => void start()} />
          )}
          {tapError ? <Banner tone="danger" body={tapError} /> : null}
          {create.isError ? <Banner tone="danger" body={errorMessage(create.error, t, 'money')} /> : null}
        </>
      )}

      <View style={{ gap: space[3] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
          <AppText variant="meta" color="muted" align="center" style={{ flexShrink: 1 }}>
            {demo ? t('tap.supportedWhenLive') : t('tap.supported')}
          </AppText>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space[2] }}>
          <View style={chip}>
            <Icon name="card-outline" size={16} color="primary" />
            <AppText variant="meta" weight="semibold">
              {t('schemes.VISA')}
            </AppText>
          </View>
          <View style={chip}>
            <Icon name="card-outline" size={16} color="primary" />
            <AppText variant="meta" weight="semibold">
              {t('schemes.MASTERCARD')}
            </AppText>
          </View>
          <View style={chip}>
            <ContactlessIcon size={18} />
            <AppText variant="meta" weight="semibold">
              {t('tap.contactless')}
            </AppText>
          </View>
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[3], padding: space[4], borderRadius: radius.surface, backgroundColor: colors.surfaceAlt }}>
        <Icon name="shield-checkmark" size={32} color="success" />
        <View style={{ flexShrink: 1, gap: 2 }}>
          <AppText weight="semibold">{t('tap.secureTitle')}</AppText>
          <AppText variant="meta" color="muted">
            {t('tap.secureBody')}
          </AppText>
        </View>
      </View>

      {demo ? (
        <View style={{ gap: space[2] }}>
          <AppText variant="meta" color="muted" align="center">
            {t('tap.otherWays')}
          </AppText>
          <Grid minItemWidth={150} maxColumns={2} gap={space[2]}>
            <View key="qr">
              <Button variant="secondary" icon="qr-code-outline" label={t('tap.useQr')} onPress={() => router.replace({ pathname: '/accept', params: { amount: digits || undefined, method: 'QR' } })} />
            </View>
            <View key="mm">
              <Button variant="secondary" icon="phone-portrait-outline" label={t('tap.useMobile')} onPress={() => router.replace({ pathname: '/accept', params: { amount: digits || undefined, method: 'MOBILE_MONEY' } })} />
            </View>
          </Grid>
        </View>
      ) : null}
    </Screen>
  );
}
