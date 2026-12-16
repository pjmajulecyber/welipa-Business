import * as Haptics from 'expo-haptics';
import { Platform, Pressable, View } from 'react-native';

import { displayDecimals } from '@/lib/money';
import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del'] as const;

/**
 * Till keypad for amounts. Works on the raw digit string so no float is ever involved.
 * Currencies shown without decimals (KES, TZS) accept whole units only.
 */
export function AmountPad({ value, onChange, currency, maxDigits = 7, deleteLabel }: { value: string; onChange: (v: string) => void; currency: string; maxDigits?: number; deleteLabel: string }) {
  const { colors, radius, space } = useTheme();
  const decimals = displayDecimals(currency);
  const press = (k: (typeof KEYS)[number]) => {
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    if (k === 'del') return onChange(value.slice(0, -1));
    const next = (value === '0' ? '' : value) + k;
    const digits = next.replace(/^0+/, '');
    if (digits.length > maxDigits + (decimals ? 0 : 0)) return;
    onChange(digits);
  };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
      {KEYS.map((k) => (
        <Pressable
          key={k}
          accessibilityRole="button"
          accessibilityLabel={k === 'del' ? deleteLabel : k}
          onPress={() => press(k)}
          onLongPress={k === 'del' ? () => onChange('') : undefined}
          style={({ pressed }) => ({ flexBasis: '31%', flexGrow: 1, height: 58, borderRadius: radius.control + 2, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.primarySoft : colors.surface, borderWidth: 1, borderColor: colors.line })}>
          {k === 'del' ? (
            <Icon name="backspace-outline" />
          ) : (
            <AppText variant="heading" weight="semibold" allowFontScaling={false}>
              {k}
            </AppText>
          )}
        </Pressable>
      ))}
    </View>
  );
}
