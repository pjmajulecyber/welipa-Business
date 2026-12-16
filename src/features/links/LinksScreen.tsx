import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { PaymentLink, PaymentLinkStatus } from '@/api/schemas';
import { AppText, Button, Card, Divider, EmptyState, ErrorState, IconBadge, ListRow, LoadingRows, MoneyText, Pill, Reveal, Screen, Segmented } from '@/components';
import { formatRelative } from '@/lib/dates';
import { useTheme } from '@/theme';

import { usePermissions } from '../me/hooks';
import { useLinks } from './hooks';

export const LINK_TONE = { ACTIVE: 'primary', PAID: 'success', EXPIRED: 'neutral', CANCELLED: 'neutral' } as const;
export const LINK_ICON = { ACTIVE: 'radio-button-on', PAID: 'checkmark-circle', EXPIRED: 'alarm-outline', CANCELLED: 'remove-circle-outline' } as const;

export function LinkRow({ link, onPress }: { link: PaymentLink; onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <ListRow
      leading={<IconBadge icon="link-outline" tone={LINK_TONE[link.status]} />}
      title={link.description}
      onPress={onPress}
      trailing={<MoneyText amount={link.amount} currency={link.currency} variant="body" weight="bold" />}
      subtitle={
        <View style={{ gap: 6 }}>
          <AppText variant="meta" color="muted" numberOfLines={1}>
            {[link.customerName, link.status === 'ACTIVE' ? t('links.expires', { when: formatRelative(link.expiresAt, t).replace('ago', '') }) : link.paidAt ? t('links.paidWhen', { when: formatRelative(link.paidAt, t) }) : formatRelative(link.createdAt, t)].filter(Boolean).join(' · ')}
          </AppText>
          <Pill label={t(`links.status.${link.status}`)} tone={LINK_TONE[link.status]} icon={LINK_ICON[link.status]} />
        </View>
      }
    />
  );
}

export function LinksScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const perms = usePermissions();
  const [status, setStatus] = useState<PaymentLinkStatus>('ACTIVE');
  const q = useLinks(status);
  const items = q.data ?? [];
  return (
    <Screen title={t('links.title')} back onRefresh={() => void q.refetch()} footer={perms.can('MANAGE_PAYMENT_LINKS') ? <Button label={t('links.new')} icon="add" onPress={() => router.push('/links/new')} /> : undefined}>
      <Segmented
        label={t('links.filter')}
        value={status}
        onChange={setStatus}
        options={(['ACTIVE', 'PAID', 'EXPIRED', 'CANCELLED'] as const).map((s) => ({ value: s, label: t(`links.status.${s}`) }))}
      />
      <Card padded={false}>
        {q.isPending ? (
          <LoadingRows rows={3} />
        ) : q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState icon="link-outline" title={t(`links.empty.${status}`)} body={status === 'ACTIVE' ? t('links.emptyBody') : undefined} />
        ) : (
          items.map((l, i) => (
            <Reveal key={l.id} index={i}>
              {i > 0 ? <Divider inset={space[4]} /> : null}
              <LinkRow link={l} onPress={() => router.push(`/links/${l.id}`)} />
            </Reveal>
          ))
        )}
      </Card>
    </Screen>
  );
}
