import { Pressable, View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

export function Checkbox({ label, checked, onChange, error }: { label: string; checked: boolean; onChange: (v: boolean) => void; error?: string | null }) {
  const { colors, space, touch, radius } = useTheme();
  return (
    <View style={{ gap: space[1] }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked }}
        onPress={() => onChange(!checked)}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: touch, paddingVertical: space[2], paddingHorizontal: space[2], borderRadius: radius.control, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}>
        <Icon name={checked ? 'checkbox' : 'square-outline'} size={24} color={error ? 'danger' : checked ? 'primary' : 'muted'} />
        <AppText style={{ flex: 1 }}>{label}</AppText>
      </Pressable>
      {error ? (
        <AppText variant="meta" color="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}
