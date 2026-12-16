import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Share, View } from 'react-native';

import { AppText, Banner, Button, Card, ConfirmDialog, DetailRow, Divider, ErrorState, HeroSurface, LoadingRows, MoneyText, Pill, Reveal, Screen, SectionHeader } from '@/components';
import { DEV_TOOLS_ENABLED } from '@/dev/flags';
import { devControl } from '@/dev/mockBridge';
import { formatDate, formatRelative } from '@/lib/dates';
import { errorMessage } from '@/lib/errorMessage';
import { formatMoney } from '@/lib/money';
import { useTheme } from '@/theme';

import { employeeName, useBranches, useEmployees, useMerchant, usePermissions } from '../me/hooks';
import { usePayment } from '../payments/hooks';
import { PaymentRow } from '../payments/components';
import { methodLabel } from '../payments/names';
import { useCancelLink, useLink } from './hooks';
import { LINK_ICON, LINK_TONE } from './LinksScreen';

function LinkedPayment({ id }: { id: string }) {
  const router = useRouter();
  const p = usePayment(id);
  if (!p.data) return <LoadingRows rows={1} />;
  return <PaymentRow payment={p.data} onPress={() => router.push(`/transactions/${id}`)} showDay />;
}

export function LinkDetailScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { space } = useTheme();
  const q = useLink(id);
  const merchant = useMerchant();
  const branches = useBranches();
  const perms = usePermissions();
  const employees = useEmployees(perms.can('MANAGE_TEAM'));
  const cancel = useCancelLink();
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const link = q.data;

  if (!link) {
    return (
      <Screen title={t('links.detail')} back>
        {q.isError ? <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : <LoadingRows rows={4} />}
      </Screen>
    );
  }

  const business = merchant.data?.tradingName ?? '';
  const message = t('links.shareMessage', { business, amount: formatMoney(link.amount, link.currency), description: link.description, url: link.url });
  const active = link.status === 'ACTIVE';

  const copy = async () => {
    await Clipboard.setStringAsync(link.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Screen title={t('links.detail')} back onRefresh={() => void q.refetch()}>
      <Reveal>
        <HeroSurface>
          <View style={{ gap: space[2] }}>
            <Pill label={t(`links.status.${link.status}`)} tone={LINK_TONE[link.status]} icon={LINK_ICON[link.status]} />
            <AppText variant="meta" color="onHeroMuted" numberOfLines={2}>
              {link.description}
            </AppText>
            <MoneyText amount={link.amount} currency={link.currency} variant="display" color="onHero" />
            <AppText variant="meta" color="onHeroMuted">
              {active ? t('links.expiresOn', { when: formatDate(new Date(link.expiresAt), t) }) : link.paidAt ? t('links.paidWhen', { when: formatRelative(link.paidAt, t) }) : t('links.createdWhen', { when: formatRelative(link.createdAt, t) })}
            </AppText>
          </View>
        </HeroSurface>
      </Reveal>

      {link.sandbox ? <Banner tone="pending" icon="flask-outline" body={t('links.demo')} /> : null}

      {active ? (
        <Reveal index={1}>
          <Card style={{ gap: space[3] }}>
            <AppText variant="meta" color="muted">
              {t('links.url')}
            </AppText>
            <AppText weight="semibold" selectable numberOfLines={2}>
              {link.url}
            </AppText>
            <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 140 }}>
                <Button label={t('links.whatsapp')} icon="logo-whatsapp" onPress={() => void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`)} />
              </View>
              <View style={{ flex: 1, minWidth: 140 }}>
                <Button label={copied ? t('links.copied') : t('links.copy')} icon={copied ? 'checkmark' : 'copy-outline'} variant="secondary" onPress={() => void copy()} />
              </View>
            </View>
            <Button label={t('links.shareOther')} icon="share-outline" variant="ghost" onPress={() => void Share.share({ message })} />
          </Card>
        </Reveal>
      ) : null}

      <Reveal index={2}>
        <Card style={{ gap: space[1] }}>
          <DetailRow label={t('links.branch')} value={branches.byId.get(link.branchId)?.name ?? '—'} />
          <DetailRow label={t('links.customer')} value={[link.customerName, link.customerPhoneMasked].filter(Boolean).join(' · ') || t('links.anyCustomer')} />
          <DetailRow label={t('links.methods')} value={link.allowedMethods.map((m) => methodLabel(m, t)).join(', ')} />
          <DetailRow label={t('links.createdBy')} value={employeeName(employees.byId.get(link.createdBy)) || '—'} />
          <DetailRow label={t('links.created')} value={formatDate(new Date(link.createdAt), t)} />
        </Card>
      </Reveal>

      {link.paymentIds.length > 0 ? (
        <>
          <SectionHeader title={t('links.payments')} />
          <Card padded={false}>
            {link.paymentIds.map((pid, i) => (
              <View key={pid}>
                {i > 0 ? <Divider inset={space[4]} /> : null}
                <LinkedPayment id={pid} />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {active && DEV_TOOLS_ENABLED ? (
        <Button
          label={t('links.simulate')}
          icon="flask-outline"
          variant="secondary"
          loading={simulating}
          onPress={async () => {
            setSimulating(true);
            await devControl().payLink(link.id);
            await q.refetch();
            setSimulating(false);
          }}
        />
      ) : null}
      {active && perms.can('MANAGE_PAYMENT_LINKS') ? <Button label={t('links.cancel')} variant="danger" icon="close-circle-outline" onPress={() => setConfirm(true)} /> : null}
      {cancel.isError ? <Banner tone="danger" body={errorMessage(cancel.error, t)} /> : null}
      <ConfirmDialog
        visible={confirm}
        title={t('links.cancelTitle')}
        body={t('links.cancelBody')}
        confirmLabel={t('links.cancel')}
        cancelLabel={t('common.keep')}
        destructive
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate(link.id, { onSettled: () => setConfirm(false) })}
        onCancel={() => setConfirm(false)}
      />
    </Screen>
  );
}
