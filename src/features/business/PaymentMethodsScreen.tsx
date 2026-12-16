import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Banner, Card, Divider, ErrorState, IconBadge, ListRow, LoadingRows, Pill, Reveal, Screen } from '@/components';
import { useTheme } from '@/theme';

import { useActiveBranch, useCapabilities, usePermissions } from '../me/hooks';
import { METHOD_ICON, methodLabel } from '../payments/names';
import { BranchScopePicker } from './shared';

/** What this branch can accept right now, and why not when it can't. Read-only: computed by the backend. */
export function PaymentMethodsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const active = useActiveBranch();
  const perms = usePermissions();
  const [branchId, setBranchId] = useState<string | null>(null);
  const id = branchId ?? active.id;
  const caps = useCapabilities(id);
  return (
    <Screen title={t('business.methods')} back onRefresh={() => void caps.refetch()}>
      <BranchScopePicker value={id} onChange={setBranchId} allowAll={false} />
      <AppText color="muted">{t('methodsScreen.intro')}</AppText>
      {caps.isPending ? (
        <LoadingRows rows={4} />
      ) : caps.isError || !caps.data ? (
        <ErrorState onRetry={() => void caps.refetch()} />
      ) : (
        caps.data.methods.map((m, i) => (
          <Reveal key={m.method} index={i}>
            <Card padded={false}>
              <ListRow
                leading={<IconBadge icon={METHOD_ICON[m.method]} tone={m.available ? 'success' : 'neutral'} />}
                title={methodLabel(m.method, t)}
                subtitle={
                  <View style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
                      <Pill label={m.available ? t('methodsScreen.available') : t('methodsScreen.unavailable')} tone={m.available ? 'success' : 'neutral'} icon={m.available ? 'checkmark-circle' : 'remove-circle-outline'} />
                      {m.sandbox ? <Pill label={t('methodsScreen.sandbox')} tone="pending" icon="flask-outline" /> : null}
                    </View>
                    {m.reason ? (
                      <AppText variant="meta" color="muted">
                        {t(`availability.${m.reason}`)}
                      </AppText>
                    ) : null}
                  </View>
                }
              />
              {m.providers.length > 0 ? (
                <>
                  <Divider />
                  <View style={{ padding: space[4], gap: space[2] }}>
                    {m.providers.map((p) => (
                      <View key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[3] }}>
                        <AppText>{p.name}</AppText>
                        <AppText variant="meta" color={p.available ? 'success' : 'muted'} style={{ flexShrink: 1, textAlign: 'right' }}>
                          {p.available ? t('methodsScreen.connected') : (p.note ?? t('methodsScreen.notConnected'))}
                        </AppText>
                      </View>
                    ))}
                  </View>
                </>
              ) : null}
            </Card>
          </Reveal>
        ))
      )}
      <Banner tone="info" icon="shield-checkmark-outline" body={t('methodsScreen.integrationNote')} />
      {perms.can('MANAGE_BRANCHES') && id ? <AppText variant="meta" color="primary" weight="semibold" accessibilityRole="link" onPress={() => router.push(`/branches/edit/${id}`)}>{t('methodsScreen.editBranch')}</AppText> : null}
    </Screen>
  );
}
