import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApi } from '@/api/ApiProvider';
import { AppText, Banner, Button, Card, DetailRow, Grid, Icon, IconBadge, IconButton, LoadingRows, MAX_WIDTH, OfflineBanner, Pill, Screen, useLayout } from '@/components';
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
import { ApplePayLogo, GooglePayLogo, MastercardLogo, VisaLogo } from './CardNetworkLogos';
import { TapLineArt } from './ContactlessIllustration';

/**
 * Real SDK phases (confirm → tapping → submitting) and demo phases (waiting → processing →
 * declined). A successful demo, like a verified real payment, continues on the dedicated
 * Payment Successful screen.
 */
type Phase = 'confirm' | 'tapping' | 'submitting' | 'demoWaiting' | 'demoProcessing' | 'demoDeclined';

/**
 * The amount typed straight into the dome, currency first ("KES 2,000"): whole amounts from the
 * keypad, thousands separators added as you type. The currency prefix is part of the value so the
 * cursor sits right after it, and stripping non-digits removes it again on every change.
 */
function DomeAmount({
  digits,
  onChange,
  currency,
  label,
  error,
  autoFocus,
}: {
  digits: string;
  onChange: (v: string) => void;
  currency: string;
  label: string;
  error: string | null;
  autoFocus: boolean;
}) {
  const { colors, space, fonts } = useTheme();
  const [focused, setFocused] = useState(false);
  const shown = `${currency} ${digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : ''}`;
  return (
    <View style={{ alignItems: 'center', gap: space[2] }}>
      <TextInput
        testID="tap-amount"
        accessibilityLabel={label}
        accessibilityHint={error ?? undefined}
        value={shown}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7))}
        keyboardType="number-pad"
        inputMode="numeric"
        autoFocus={autoFocus}
        selectionColor={colors.onHero}
        cursorColor={colors.onHero}
        maxFontSizeMultiplier={1.3}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          {
            alignSelf: 'stretch',
            textAlign: 'center',
            color: colors.onHero,
            fontFamily: fonts.bold,
            fontSize: 44,
            lineHeight: 54,
            paddingVertical: space[1],
            fontVariant: ['tabular-nums'],
          },
          Platform.OS === 'web' && ({ outlineStyle: 'none' } as object),
        ]}
      />
      <View
        style={{
          width: 200,
          height: 2,
          borderRadius: 1,
          backgroundColor: error ? colors.heroNegative : focused ? colors.onHero : colors.heroLine,
        }}
      />
      {error ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          <Icon name="alert-circle" size={16} color="heroNegative" />
          <AppText variant="meta" weight="semibold" style={{ color: colors.heroNegative }} accessibilityLiveRegion="polite">
            {error}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Page frame for Tap to Pay: a full-width brand dome (flat `heroTop`, semicircular bottom edge)
 * running under the status bar, then the regular content column and a sticky footer. Page-local,
 * so the shared `Screen` stays as it is.
 */
function TapPage({ dome, children, footer }: { dome: ReactNode; children?: ReactNode; footer?: ReactNode }) {
  const { colors, space, layout } = useTheme();
  const { margin, width } = useLayout();
  const insets = useSafeAreaInsets();
  const column = {
    width: '100%',
    maxWidth: MAX_WIDTH + margin * 2,
    alignSelf: 'center',
    paddingHorizontal: margin,
  } as const;
  const curve = Math.min(width / 2, 360);
  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space[8] }}>
          <View
            testID="tap-dome"
            style={{
              backgroundColor: colors.heroTop,
              borderBottomLeftRadius: curve,
              borderBottomRightRadius: curve,
              paddingTop: insets.top + space[2],
              paddingBottom: Math.min(96, Math.max(space[8], Math.round(curve * 0.34))),
            }}>
            <View style={[column, { gap: space[4] }]}>{dome}</View>
          </View>
          <View style={[column, { gap: layout.sectionGap, paddingTop: space[6] }]}>
            <OfflineBanner />
            {children}
          </View>
        </ScrollView>
        {footer ? (
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: colors.line,
              backgroundColor: colors.surface,
            }}>
            <View style={[column, { paddingVertical: space[4], gap: space[2] }]}>{footer}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Supported card networks and wallets, in their own brand colours (white tiles in dark mode). */
function SupportedCards({ caption }: { caption: string | null }) {
  const { t } = useTranslation();
  const { colors, space, radius, scheme } = useTheme();
  const tile = {
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.surface,
    backgroundColor: scheme === 'dark' ? colors.receiptPaper : 'transparent',
  } as const;
  return (
    <View style={{ gap: space[3] }}>
      <AppText variant="subheading" weight="semibold" color="primary" align="center" accessibilityRole="header">
        {t('tap.supportedCards')}
      </AppText>
      <View accessible accessibilityRole="image" accessibilityLabel={t('tap.logosLabel')} style={{ width: '100%', maxWidth: 400, alignSelf: 'center' }}>
        <Grid minItemWidth={64} maxColumns={4} gap={space[3]}>
          <View key="visa" style={tile}>
            <VisaLogo height={20} />
          </View>
          <View key="mc" style={tile}>
            <MastercardLogo height={32} />
          </View>
          <View key="gpay" style={tile}>
            <GooglePayLogo height={22} />
          </View>
          <View key="apay" style={tile}>
            <ApplePayLogo height={30} />
          </View>
        </Grid>
      </View>
      {caption ? (
        <AppText variant="meta" color="muted" align="center">
          {caption}
        </AppText>
      ) : null}
    </View>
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
  const { space, colors, radius, fonts } = useTheme();
  const { width: winWidth, margin } = useLayout();
  const contentWidth = Math.min(winWidth, MAX_WIDTH + margin * 2) - margin * 2;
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
  const local = useQuery({
    queryKey: ['softpos-eligibility'],
    queryFn: () => softPos.checkEligibility(),
    staleTime: 60_000,
  });
  const devices = useQuery({
    queryKey: qk.devices,
    queryFn: () => api.listDevices(),
  });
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
    const p = await create
      .mutateAsync({
        req: {
          method: 'CARD_SOFTPOS',
          amount,
          currency,
          branchId: active.id,
          description: params.note || null,
        },
        key,
      })
      .catch(() => null);
    if (!p?.softposSession) {
      if (p) router.replace(`/payment/${p.id}`);
      return;
    }
    setPhase('tapping');
    const outcome = await softPos.startTap({
      softposSession: p.softposSession,
      amount,
      currency,
    });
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

  const demoPill = demo ? (
    <View
      testID="demo-mode-label"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: space[3],
        paddingVertical: 6,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: colors.heroLine,
        backgroundColor: colors.heroSoft,
        flexShrink: 0,
      }}>
      <Icon name="flask-outline" size={14} color="onHero" />
      <AppText variant="meta" weight="semibold" allowFontScaling={false} style={{ color: colors.onHero }}>
        {t('tapDemo.modeShort')}
      </AppText>
    </View>
  ) : null;

  /** Header row inside the dome: back, page title, Demo Mode. */
  const domeHeader = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        minHeight: 56,
      }}>
      <View style={{ minWidth: 48, alignItems: 'flex-start' }}>{busy ? null : <IconButton icon="arrow-back" color="onHero" label={t('common.back')} onPress={goBack} />}</View>
      <AppText
        align="center"
        accessibilityRole="header"
        style={{
          flex: 1,
          minWidth: 0,
          color: colors.onHero,
          fontSize: 22,
          lineHeight: 30,
        }}>
        {t('methods.CARD_SOFTPOS')}
      </AppText>
      <View style={{ minWidth: 48, alignItems: 'flex-end', flexShrink: 0 }}>{demoPill}</View>
    </View>
  );

  /** Light header for the declined result, which is a plain page. */
  const header = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        minHeight: 56,
      }}>
      <View style={{ minWidth: 48, alignItems: 'flex-start' }}>
        <IconButton icon="arrow-back" label={t('common.back')} onPress={goBack} />
      </View>
      <AppText variant="title" align="center" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
        {t('methods.CARD_SOFTPOS')}
      </AppText>
      <View style={{ minWidth: 48, alignItems: 'flex-end', flexShrink: 0 }}>
        {demo ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: space[3],
              paddingVertical: 6,
              borderRadius: radius.pill,
              backgroundColor: colors.primarySoft,
              flexShrink: 0,
            }}>
            <Icon name="flask-outline" size={14} color="primary" />
            <AppText variant="meta" weight="semibold" color="primary" allowFontScaling={false}>
              {t('tapDemo.modeShort')}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
  const artWidth = Math.min(280, contentWidth);

  /* ---------- Waiting / processing (demo and real) ---------- */
  if (phase !== 'confirm' && phase !== 'demoDeclined') {
    const title = phase === 'demoWaiting' ? t('tapDemo.waitingTitle') : phase === 'tapping' ? t('tap.askTap') : phase === 'submitting' ? t('tap.authorising') : t('tapDemo.processing');
    const body = phase === 'demoWaiting' ? t('tapDemo.waitingBody') : phase === 'demoProcessing' ? t('tapDemo.processingBody') : t('tap.noPin');
    return (
      <TapPage
        footer={
          phase === 'demoWaiting' ? (
            <>
              <Button label={t('tapDemo.simulateTap')} icon="card-outline" onPress={() => simulate('APPROVED')} />
              <Button label={t('tapDemo.simulateDecline')} variant="secondary" onPress={() => simulate('DECLINED')} />
              <Button label={t('tapDemo.cancel')} variant="ghost" onPress={() => setPhase('confirm')} />
            </>
          ) : undefined
        }
        dome={
          <>
            {domeHeader}
            <AppText
              tabular
              align="center"
              testID="demo-amount"
              style={{
                color: colors.onHero,
                fontFamily: fonts.bold,
                fontSize: 44,
                lineHeight: 54,
              }}>
              {formatMoney(amount, currency)}
            </AppText>
            <View style={{ alignItems: 'center' }}>
              <TapLineArt width={artWidth} label={t('tap.cardWord')} />
            </View>
          </>
        }>
        <View style={{ alignItems: 'center', gap: space[1] }}>
          <AppText variant="heading" align="center" accessibilityLiveRegion="polite" testID="demo-phase">
            {title}
          </AppText>
          <AppText align="center" color="muted">
            {body}
          </AppText>
        </View>
        <AppText variant="meta" color="muted" align="center">
          {demo ? t('tapDemo.noCardRead') : t('tap.security')}
        </AppText>
      </TapPage>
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
          <AppText
            variant="display"
            tabular
            color="muted"
            style={{
              fontSize: 32,
              lineHeight: 40,
              textDecorationLine: 'line-through',
            }}>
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

  /* ---------- Entry: amount in the dome, supported cards below ---------- */
  const ready = !loading || softPos.simulated;
  return (
    <TapPage
      footer={
        ready ? (
          demo ? (
            <Button label={t('tapDemo.start')} icon="play" onPress={startDemo} />
          ) : needsActivation ? (
            <Button label={t('tap.activate')} icon="shield-checkmark-outline" loading={activate.isPending} onPress={() => activate.mutate()} />
          ) : (
            <Button label={digits ? t('tap.confirm', { amount: formatMoney(amount, currency) }) : t('tap.start')} icon="card-outline" loading={create.isPending} onPress={() => void start()} />
          )
        ) : undefined
      }
      dome={
        <>
          {domeHeader}
          <DomeAmount digits={digits} onChange={setDigits} currency={currency} label={t('tap.amountEntry', { currency })} error={amountError} autoFocus={!prefill && Platform.OS === 'web'} />
          <View style={{ alignItems: 'center', paddingTop: space[2] }}>
            <TapLineArt width={artWidth} label={t('tap.cardWord')} />
          </View>
        </>
      }>
      {!ready ? (
        <LoadingRows rows={2} />
      ) : (
        <>
          {needsActivation && !demo ? (
            <Card style={{ gap: space[3] }}>
              <IconBadge icon="shield-checkmark-outline" size={44} />
              <AppText variant="subheading">{t('tap.activateTitle')}</AppText>
              <AppText color="muted">{t('tap.activateBody')}</AppText>
              {activate.isError ? <Banner tone="danger" body={errorMessage(activate.error, t)} /> : null}
            </Card>
          ) : null}
          {tapError ? <Banner tone="danger" body={tapError} /> : null}
          {create.isError ? <Banner tone="danger" body={errorMessage(create.error, t, 'money')} /> : null}
        </>
      )}

      <SupportedCards caption={demo ? t('tap.acceptedWhenLive') : null} />

      {demo && ready ? <Banner tone="info" icon="information-circle" title={t('tapDemo.infoTitle')} body={`${t('tapDemo.infoBody')} ${unavailableReason ?? t('tapDemo.notLiveShort')}`} /> : null}

      {demo ? (
        <View style={{ gap: space[2] }}>
          <AppText variant="meta" color="muted" align="center">
            {t('tap.otherWays')}
          </AppText>
          <Grid minItemWidth={150} maxColumns={2} gap={space[2]}>
            <View key="qr">
              <Button
                variant="secondary"
                icon="qr-code-outline"
                label={t('tap.useQr')}
                onPress={() =>
                  router.replace({
                    pathname: '/accept',
                    params: { amount: digits || undefined, method: 'QR' },
                  })
                }
              />
            </View>
            <View key="mm">
              <Button
                variant="secondary"
                icon="phone-portrait-outline"
                label={t('tap.useMobile')}
                onPress={() =>
                  router.replace({
                    pathname: '/accept',
                    params: {
                      amount: digits || undefined,
                      method: 'MOBILE_MONEY',
                    },
                  })
                }
              />
            </View>
          </Grid>
        </View>
      ) : null}
    </TapPage>
  );
}
