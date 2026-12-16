import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

/** Dots showing how many digits of the Welipa passcode have been entered. */
export function PasscodeDots({ length, filled, error }: { length: number; filled: number; error?: boolean }) {
  const { colors, space } = useTheme();
  const { t } = useTranslation();
  return (
    <View
      accessible
      accessibilityLabel={t('passcode.entered', { count: filled, total: length })}
      style={{ flexDirection: 'row', gap: space[4], justifyContent: 'center', paddingVertical: space[4] }}>
      {Array.from({ length }, (_, i) => (
        <View
          key={i}
          style={{
            width: 16,
            height: 16,
            borderRadius: 8,
            borderWidth: 2,
            borderColor: error ? colors.danger : colors.primary,
            backgroundColor: i < filled ? (error ? colors.danger : colors.primary) : 'transparent',
          }}
        />
      ))}
    </View>
  );
}

/** On-screen keypad for the Welipa passcode. Digits are never echoed or announced. */
export function PasscodePad({ onDigit, onDelete, extra, disabled }: { onDigit: (d: string) => void; onDelete: () => void; extra?: { icon: IconName; label: string; onPress: () => void }; disabled?: boolean }) {
  const { colors, radius, space } = useTheme();
  const { t } = useTranslation();
  const rows = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']];
  const key = (content: React.ReactNode, label: string, onPress: () => void, id: string) => (
    <Pressable
      key={id}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        height: 60,
        borderRadius: radius.control,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? colors.primarySoft : 'transparent',
        opacity: disabled ? 0.4 : 1,
      })}>
      {content}
    </Pressable>
  );
  const digit = (d: string) => key(<AppText variant="title" weight="semibold" allowFontScaling={false}>{d}</AppText>, d, () => onDigit(d), d);
  return (
    <View style={{ gap: space[1], maxWidth: 340, alignSelf: 'center', width: '100%' }}>
      {rows.map((r) => (
        <View key={r.join()} style={{ flexDirection: 'row', gap: space[1] }}>
          {r.map(digit)}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: space[1] }}>
        {extra ? key(<Icon name={extra.icon} size={28} color="primary" />, extra.label, extra.onPress, 'extra') : <View style={{ flex: 1 }} />}
        {digit('0')}
        {key(<Icon name="backspace-outline" size={26} />, t('passcode.delete'), onDelete, 'del')}
      </View>
    </View>
  );
}
