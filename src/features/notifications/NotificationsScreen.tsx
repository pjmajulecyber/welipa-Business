import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { AppNotification } from '@/api/schemas';
import { AppText, Button, Card, Divider, EmptyState, ErrorState, type IconName, IconBadge, ListRow, LoadingRows, Reveal, Screen } from '@/components';
import type { Tone } from '@/components/Tiles';
import { formatRelative } from '@/lib/dates';
import { useTheme } from '@/theme';

import { useMarkRead, useNotifications } from './hooks';

const KIND: Record<AppNotification['kind'], { icon: IconName; tone: Tone }> = {
  PAYMENT_SUCCESS: { icon: 'checkmark-circle', tone: 'success' },
  PAYMENT_FAILED: { icon: 'close-circle', tone: 'danger' },
  PAYMENT_PENDING: { icon: 'help-circle-outline', tone: 'checking' },
  REFUND: { icon: 'return-down-back-outline', tone: 'pending' },
  SETTLEMENT: { icon: 'business-outline', tone: 'success' },
  BRANCH: { icon: 'storefront-outline', tone: 'primary' },
  TEAM: { icon: 'people-outline', tone: 'primary' },
  SECURITY: { icon: 'shield-outline', tone: 'danger' },
  RECONCILIATION: { icon: 'git-compare-outline', tone: 'pending' },
  VERIFICATION: { icon: 'shield-checkmark-outline', tone: 'primary' },
};

function hrefFor(n: AppNotification): Href | null {
  const tg = n.target;
  if (!tg) return null;
  switch (tg.type) {
    case 'payment':
      return `/transactions/${tg.id}`;
    case 'settlement':
      return `/settlements/${tg.id}`;
    case 'exception':
      return `/reconciliation/${tg.id}`;
    case 'branch':
      return `/branches/${tg.id}`;
    case 'employee':
      return `/team/${tg.id}`;
    case 'kyb':
      return '/verification';
  }
}

export function NotificationsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space, colors } = useTheme();
  const q = useNotifications();
  const mark = useMarkRead();
  const items = q.data ?? [];
  const unread = items.some((n) => !n.read);
  return (
    <Screen title={t('notifications.title')} back onRefresh={() => void q.refetch()} headerRight={unread ? <Button label={t('notifications.markAll')} compact variant="ghost" block={false} loading={mark.isPending && mark.variables === 'all'} onPress={() => mark.mutate('all')} /> : undefined}>
      <Card padded={false}>
        {q.isPending ? (
          <LoadingRows rows={5} />
        ) : q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState icon="notifications-outline" title={t('notifications.empty')} />
        ) : (
          items.map((n, i) => {
            const k = KIND[n.kind];
            const href = hrefFor(n);
            return (
              <Reveal key={n.id} index={Math.min(i, 6)}>
                {i > 0 ? <Divider inset={space[4]} /> : null}
                <View style={{ backgroundColor: n.read ? 'transparent' : colors.primarySoft }}>
                  <ListRow
                    leading={<IconBadge icon={k.icon} tone={k.tone} />}
                    title={n.title}
                    accessibilityLabel={`${n.read ? '' : `${t('notifications.unread')}, `}${n.title}. ${n.body}`}
                    chevron={!!href}
                    onPress={() => {
                      if (!n.read) mark.mutate(n.id);
                      if (href) router.push(href);
                    }}
                    subtitle={
                      <View style={{ gap: 4 }}>
                        <AppText variant="meta" color="muted">
                          {n.body}
                        </AppText>
                        <AppText variant="meta" color="muted">
                          {formatRelative(n.at, t)}
                        </AppText>
                      </View>
                    }
                  />
                </View>
              </Reveal>
            );
          })
        )}
      </Card>
      <AppText variant="meta" color="muted">
        {t('notifications.verifiedOnly')}
      </AppText>
    </Screen>
  );
}
