import { forwardRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Platform, TextInput, View, type TextInputProps } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';

export type TextFieldProps = TextInputProps & {
  label: string;
  helper?: string;
  error?: string | null;
  /** Rendered before the input, e.g. a dial code. */
  prefix?: ReactNode;
};

export const TextField = forwardRef<ComponentRef<typeof TextInput>, TextFieldProps>(function TextField({ label, helper, error, prefix, style, onFocus, onBlur, ...rest }, ref) {
  const { colors, radius, space, fonts, type, touch } = useTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? colors.danger : focused ? colors.primary : colors.line;
  return (
    <View style={{ gap: space[1] }}>
      <AppText weight="semibold" nativeID={`${label}-label`}>
        {label}
      </AppText>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touch,
          borderWidth: focused || error ? 2 : 1,
          borderColor,
          borderRadius: radius.control,
          backgroundColor: rest.editable === false ? colors.surfaceAlt : colors.surface,
          paddingHorizontal: space[3],
          gap: space[2],
        }}>
        {prefix}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? helper}
          placeholderTextColor={colors.muted}
          maxFontSizeMultiplier={2}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[{ flex: 1, color: colors.ink, fontFamily: fonts.regular, ...type.body, paddingVertical: space[2] }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object), style]}
          {...rest}
        />
      </View>
      {error ? (
        <AppText variant="meta" color="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : helper ? (
        <AppText variant="meta" color="muted">
          {helper}
        </AppText>
      ) : null}
    </View>
  );
});
