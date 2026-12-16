import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/network';
import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Banner } from './Banner';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Skeleton } from './Skeleton';

export function LoadingRows({ rows = 3 }: { rows?: number }) {
  const { space } = useTheme();
  const { t } = useTranslation();
  return (
    <View accessible accessibilityLabel={t('common.loading')} accessibilityRole="progressbar" style={{ gap: space[4], padding: space[4] }}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space[3], alignItems: 'center' }}>
          <Skeleton width={40} height={40} />
          <View style={{ flex: 1, gap: space[2] }}>
            <Skeleton width="60%" />
            <Skeleton width="35%" height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: { label: string; onPress: () => void } }) {
  const { space } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: space[3], padding: space[6] }}>
      <Icon name={icon} size={32} color="muted" />
      <AppText variant="subheading" align="center">
        {title}
      </AppText>
      {body ? (
        <AppText color="muted" align="center">
          {body}
        </AppText>
      ) : null}
      {action ? <Button label={action.label} onPress={action.onPress} block={false} /> : null}
    </View>
  );
}

export function ErrorState({ body, onRetry }: { body?: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  const { space } = useTheme();
  return (
    <View style={{ gap: space[3], padding: space[4] }}>
      <Banner tone="danger" title={t('state.errorTitle')} body={body ?? t('state.errorBody')} />
      {onRetry ? <Button variant="secondary" label={t('common.retry')} icon="refresh" onPress={onRetry} /> : null}
    </View>
  );
}

/** Shown at the top of data screens when the device is offline. */
export function OfflineBanner() {
  const { t } = useTranslation();
  const online = useIsOnline();
  if (online) return null;
  return <Banner tone="neutral" icon="cloud-offline-outline" title={t('state.offlineTitle')} body={t('state.offlineBody')} />;
}
