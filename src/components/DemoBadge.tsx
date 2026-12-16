import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { IS_MOCK } from '@/api/config';
import { useTheme } from '@/theme';

import { AppText } from './AppText';

/** Visible whenever the app runs against the mock API. */
export function DemoBadge() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  if (!IS_MOCK) return null;
  return (
    <View
      accessible
      accessibilityLabel={t('common.demoDataA11y')}
      style={{ borderWidth: 1, borderColor: colors.pending, borderStyle: 'dashed', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2, maxWidth: '100%' }}>
      <AppText variant="meta" weight="semibold" color="pending">
        {t('common.demoData')}
      </AppText>
    </View>
  );
}
