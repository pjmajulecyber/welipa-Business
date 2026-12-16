import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTheme, type ColorTokens } from '@/theme';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';
import { PressableScale } from './Motion';

export type Tone = 'primary' | 'success' | 'pending' | 'checking' | 'danger' | 'neutral';

export const TONES: Record<Tone, { fg: keyof ColorTokens; bg: keyof ColorTokens }> = {
  primary: { fg: 'primary', bg: 'primarySoft' },
  success: { fg: 'success', bg: 'successSoft' },
  pending: { fg: 'pending', bg: 'pendingSoft' },
  checking: { fg: 'checking', bg: 'checkingSoft' },
  danger: { fg: 'danger', bg: 'dangerSoft' },
  neutral: { fg: 'muted', bg: 'surfaceAlt' },
};

/** Tinted square holding an icon (corner radius scales with the shared radius). */
export function IconBadge({ icon, tone = 'primary', size = 40 }: { icon: IconName; tone?: Tone; size?: number }) {
  const { colors, radius } = useTheme();
  const t = TONES[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: radius.control * (size / 40), backgroundColor: colors[t.bg], alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={size * 0.5} color={t.fg} />
    </View>
  );
}

/**
 * A labelled figure with an icon and an explanatory caption. The caption states what the money
 * is (e.g. "Not in your bank yet"), so different money states are never confused.
 * Place inside a `Grid`: the tile fills its cell and matches the height of its row.
 */
export function StatTile({ icon, tone, label, value, caption, onPress, accessibilityLabel }: { icon: IconName; tone: Tone; label: string; value: ReactNode; caption?: string; onPress?: () => void; accessibilityLabel?: string }) {
  const { colors, radius, space } = useTheme();
  const body = (
    <View style={{ gap: space[3], padding: space[4], flexGrow: 1 }}>
      <View style={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <IconBadge icon={icon} tone={tone} size={28} />
          {onPress ? <Icon name="chevron-forward" size={16} color="muted" /> : null}
        </View>
        <AppText variant="meta" weight="semibold" color="muted">
          {label}
        </AppText>
      </View>
      <View style={{ gap: 2 }}>
        {value}
        {caption ? (
          <AppText variant="meta" color="muted">
            {caption}
          </AppText>
        ) : null}
      </View>
    </View>
  );
  const shell = { flexGrow: 1, backgroundColor: colors.surface, borderRadius: radius.surface, borderWidth: 1, borderColor: colors.line } as const;
  if (!onPress) return <View style={shell} accessible accessibilityLabel={accessibilityLabel}>{body}</View>;
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={shell}>
      {body}
    </PressableScale>
  );
}

/** Quick action: icon and label in one row. Place inside a `Grid`; it fills its cell. */
export function ActionTile({ icon, label, onPress, tone = 'primary', disabled, hint }: { icon: IconName; label: string; onPress: () => void; tone?: Tone; disabled?: boolean; hint?: string }) {
  const { colors, radius, space, touch } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ flexGrow: 1, flexDirection: 'row', alignItems: 'center', minHeight: touch + 16, backgroundColor: colors.surface, borderRadius: radius.surface, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space[3], paddingVertical: space[3], gap: space[3], opacity: disabled ? 0.5 : 1 }}>
      <IconBadge icon={icon} tone={tone} size={36} />
      <AppText variant="meta" weight="semibold" style={{ flex: 1, minWidth: 0 }}>
        {label}
      </AppText>
    </PressableScale>
  );
}

/** Small inline pill with icon + words (never colour alone). */
export function Pill({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const { colors, radius } = useTheme();
  const t = TONES[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors[t.bg], alignSelf: 'flex-start', maxWidth: '100%' }}>
      {icon ? <Icon name={icon} size={14} color={t.fg} /> : null}
      <AppText variant="meta" weight="semibold" color={t.fg} style={{ flexShrink: 1 }}>
        {label}
      </AppText>
    </View>
  );
}
