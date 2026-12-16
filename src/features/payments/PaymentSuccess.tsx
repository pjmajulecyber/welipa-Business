import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { AppText, Button, Card, DetailRow, Pill } from '@/components';
import { formatMoney } from '@/lib/money';
import { useTheme } from '@/theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const SIZE = 96;
/** Checkmark inside a 96×96 box; CHECK_LENGTH is its stroke length, used to draw it in. */
const CHECK = 'M29 49.5 L42.5 63 L68 35.5';
const CHECK_LENGTH = 58;

/**
 * Green success circle whose checkmark draws itself once. The only prominent animation in the
 * app, and shown only for a confirmed payment. Static when the user prefers reduced motion.
 */
export function SuccessMark({ label }: { label: string }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const circle = useSharedValue(reduced ? 1 : 0);
  const draw = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      circle.set(1);
      draw.set(1);
      return;
    }
    circle.set(withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic) }));
    draw.set(withDelay(200, withTiming(1, { duration: 440, easing: Easing.inOut(Easing.cubic) })));
  }, [reduced, circle, draw]);

  const circleStyle = useAnimatedStyle(() => ({ opacity: circle.get(), transform: [{ scale: 0.86 + circle.get() * 0.14 }] }));
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: CHECK_LENGTH * (1 - draw.get()) }));

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: SIZE + 24, height: SIZE + 24, borderRadius: (SIZE + 24) / 2, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View testID="success-mark" style={[{ width: SIZE, height: SIZE }, circleStyle]}>
        <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={SIZE / 2} fill={colors.success} />
          <AnimatedPath d={CHECK} stroke={colors.onPrimary} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={CHECK_LENGTH} animatedProps={checkProps} />
        </Svg>
      </Animated.View>
    </View>
  );
}

export type PaymentSuccessProps = {
  amount: string;
  currency: string;
  reference: string;
  method: string;
  /** Date and time line, already formatted for the business time zone. */
  when: string;
  demo?: boolean;
  onReceipt: () => void;
};

/**
 * "Payment Successful" confirmation. Callers must render it only for a payment the backend has
 * verified as SUCCESSFUL (or a labelled demo result), never for pending, processing or failed.
 */
export function PaymentSuccess({ amount, currency, reference, method, when, demo, onReceipt }: PaymentSuccessProps) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const money = formatMoney(amount, currency);
  return (
    <View style={{ gap: space[5] }}>
      <View style={{ alignItems: 'center', gap: space[3], paddingTop: space[2] }}>
        <SuccessMark label={t('success.a11y', { amount: money })} />
        {demo ? <Pill label={t('tapDemo.badge')} tone="pending" icon="flask-outline" /> : null}
        <AppText variant="title" align="center" accessibilityRole="header" accessibilityLiveRegion="polite">
          {t('success.title')}
        </AppText>
        <View style={{ alignItems: 'center', gap: space[1] }}>
          <AppText variant="meta" color="muted" align="center">
            {t('success.amount')}
          </AppText>
          <AppText variant="display" tabular align="center" style={{ fontSize: 40, lineHeight: 50 }}>
            {money}
          </AppText>
        </View>
      </View>
      <Card style={{ gap: space[1] }}>
        <DetailRow label={t('success.reference')} value={reference} />
        <DetailRow label={t('success.method')} value={method} />
        <DetailRow label={t('success.dateTime')} value={when} />
      </Card>
      <Button label={t('success.viewReceipt')} icon="receipt-outline" onPress={onReceipt} />
    </View>
  );
}
