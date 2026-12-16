import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { TimelineEntry } from '@/api/schemas';
import { AppText } from '@/components';
import { businessTime, dayLabel } from '@/lib/dates';
import { useTheme } from '@/theme';

/** Payment lifecycle as recorded by the engine, oldest first. Each step says who reported it. */
export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  return (
    <View>
      {entries.map((e, i) => {
        const last = i === entries.length - 1;
        return (
          <View key={`${e.at}-${i}`} style={{ flexDirection: 'row', gap: space[3] }} accessible accessibilityLabel={`${e.note ?? t(`engine.${e.status}` as 'engine.INITIATED', { defaultValue: e.status })}, ${t(`source.${e.source}`)}, ${businessTime(e.at)}`}>
            <View style={{ alignItems: 'center', width: 14 }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, marginTop: 6, backgroundColor: last ? colors.primary : colors.surface, borderWidth: 2, borderColor: last ? colors.primary : colors.line }} />
              {!last ? <View style={{ flex: 1, width: 2, backgroundColor: colors.line, marginVertical: 2 }} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: last ? 0 : space[4], gap: 2 }}>
              <AppText weight={last ? 'semibold' : 'regular'}>{e.note ?? t(`engine.${e.status}` as 'engine.INITIATED', { defaultValue: e.status })}</AppText>
              <AppText variant="meta" color="muted">
                {t(`source.${e.source}`)} · {dayLabel(e.at, t)} {businessTime(e.at)}
              </AppText>
            </View>
          </View>
        );
      })}
    </View>
  );
}
