import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';
import { TONE_COLORS } from './StatusBadge';

type Tone = 'neutral' | 'pending' | 'success' | 'danger' | 'checking' | 'info';

const ICONS: Record<Tone, IconName> = {
  neutral: 'information-circle-outline',
  info: 'information-circle-outline',
  pending: 'time-outline',
  success: 'checkmark-circle',
  danger: 'alert-circle',
  checking: 'help-circle-outline',
};

export function Banner({ tone = 'info', title, body, icon, action }: { tone?: Tone; title?: string; body?: string; icon?: IconName; action?: ReactNode }) {
  const { colors, radius, space } = useTheme();
  const c = tone === 'info' ? { fg: 'primary' as const, bg: 'primarySoft' as const } : TONE_COLORS[tone];
  return (
    <View
      accessibilityRole={tone === 'danger' || tone === 'checking' ? 'alert' : undefined}
      style={{ flexDirection: 'row', gap: space[3], padding: space[4], borderRadius: radius.surface, backgroundColor: colors[c.bg] }}>
      <Icon name={icon ?? ICONS[tone]} color={c.fg} />
      <View style={{ flex: 1, gap: space[1] }}>
        {title ? (
          <AppText weight="semibold" color={tone === 'neutral' ? 'ink' : c.fg}>
            {title}
          </AppText>
        ) : null}
        {body ? <AppText>{body}</AppText> : null}
        {action}
      </View>
    </View>
  );
}
