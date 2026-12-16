import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { NotificationSettings } from '@/api/schemas';
import { Banner, Card, Divider, ErrorState, LoadingRows, Screen, ToggleRow } from '@/components';
import { errorMessage } from '@/lib/errorMessage';

import { useNotificationSettings, useUpdateNotificationSettings } from './hooks';

const KEYS = ['pushEnabled', 'paymentSuccess', 'paymentFailed', 'settlements', 'reconciliation', 'team'] as const satisfies readonly (keyof NotificationSettings)[];

export function NotificationSettingsScreen() {
  const { t } = useTranslation();
  const q = useNotificationSettings();
  const update = useUpdateNotificationSettings();
  const s = q.data;
  return (
    <Screen title={t('profile.notificationSettings')} back>
      {q.isPending ? (
        <LoadingRows rows={5} />
      ) : q.isError || !s ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : (
        <Card padded={false}>
          {KEYS.map((k, i) => (
            <View key={k}>
              {i > 0 ? <Divider /> : null}
              <ToggleRow label={t(`notifSettings.${k}.label`)} description={t(`notifSettings.${k}.hint`)} value={s[k]} disabled={k !== 'pushEnabled' && !s.pushEnabled} onChange={(v) => update.mutate({ [k]: v })} />
            </View>
          ))}
          <Divider />
          <ToggleRow label={t('notifSettings.security.label')} description={t('notifSettings.security.hint')} value disabled onChange={() => undefined} badge={t('notifSettings.always')} />
        </Card>
      )}
      {update.isError ? <Banner tone="danger" body={errorMessage(update.error, t)} /> : null}
    </Screen>
  );
}
