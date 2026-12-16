import { useRef, type ComponentRef } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';

/**
 * One real TextInput (so paste and SMS autofill work) drawn as separate boxes.
 * Used for one-time codes sent by SMS. Never used for provider PINs.
 */
export function OtpInput({ value, onChange, length = 6, label, error, autoFocus = true }: { value: string; onChange: (v: string) => void; length?: number; label: string; error?: boolean; autoFocus?: boolean }) {
  const { colors, radius, space, fonts, type } = useTheme();
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const digits = value.split('');
  return (
    <Pressable onPress={() => ref.current?.focus()} accessible={false}>
      <View style={{ flexDirection: 'row', gap: space[2], justifyContent: 'center' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {Array.from({ length }, (_, i) => {
          const active = i === Math.min(digits.length, length - 1);
          return (
            <View
              key={i}
              style={{
                flex: 1,
                maxWidth: 52,
                aspectRatio: 0.85,
                borderRadius: radius.control,
                borderWidth: active ? 2 : 1,
                borderColor: error ? colors.danger : active ? colors.primary : colors.line,
                backgroundColor: colors.surface,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <AppText variant="heading" tabular>
                {digits[i] ?? ''}
              </AppText>
            </View>
          );
        })}
      </View>
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={length}
        autoFocus={autoFocus}
        accessibilityLabel={label}
        caretHidden
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.02, color: 'transparent', fontFamily: fonts.regular, ...type.body }}
      />
    </Pressable>
  );
}
