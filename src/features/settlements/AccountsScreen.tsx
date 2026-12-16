import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { AddSettlementAccountRequest } from '@/api/schemas';
import { AppText, Banner, Button, Card, Divider, EmptyState, ErrorState, IconBadge, ListRow, LoadingRows, Pill, Screen, Segmented, Sheet, TextField } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { useAddSettlementAccount, useSetPrimaryAccount, useSettlementAccounts } from '../business/hooks';
import { usePermissions } from '../me/hooks';

const EMPTY: AddSettlementAccountRequest = { kind: 'BANK', institution: '', accountName: '', accountNumber: '' };

export function AccountsScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const perms = usePermissions();
  const canManage = perms.can('MANAGE_SETTLEMENT_ACCOUNTS');
  const q = useSettlementAccounts();
  const add = useAddSettlementAccount();
  const primary = useSetPrimaryAccount();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [touched, setTouched] = useState(false);
  const errs = {
    institution: form.institution.trim().length < 2 ? t('accounts.institutionRequired') : null,
    accountName: form.accountName.trim().length < 2 ? t('accounts.nameRequired') : null,
    accountNumber: /^[0-9+ ]{6,20}$/.test(form.accountNumber) ? null : t('accounts.numberInvalid'),
  };

  return (
    <Screen title={t('accounts.title')} back footer={canManage ? <Button label={t('accounts.add')} icon="add" onPress={() => setOpen(true)} /> : undefined}>
      {!canManage ? <Banner tone="info" icon="lock-closed-outline" body={t('accounts.readOnly')} /> : <Banner tone="info" icon="shield-checkmark-outline" body={t('accounts.securityNote')} />}
      <Card padded={false}>
        {q.isPending ? (
          <LoadingRows rows={2} />
        ) : q.isError ? (
          <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
        ) : (q.data ?? []).length === 0 ? (
          <EmptyState icon="business-outline" title={t('accounts.empty')} />
        ) : (
          q.data?.map((a, i) => (
            <View key={a.id}>
              {i > 0 ? <Divider inset={space[4]} /> : null}
              <ListRow
                leading={<IconBadge icon={a.kind === 'BANK' ? 'business-outline' : 'phone-portrait-outline'} tone={a.primary ? 'success' : 'neutral'} />}
                title={`${a.institution} ${a.accountMasked}`}
                subtitle={
                  <View style={{ gap: 6 }}>
                    <AppText variant="meta" color="muted">
                      {`${a.accountName} · ${t(`accounts.schedule.${a.schedule}`)}`}
                    </AppText>
                    <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
                      {a.primary ? <Pill label={t('accounts.primary')} tone="success" icon="star" /> : null}
                      <Pill label={t(`accounts.status.${a.status}`)} tone={a.status === 'VERIFIED' ? 'success' : a.status === 'REJECTED' ? 'danger' : 'checking'} />
                    </View>
                  </View>
                }
                trailing={canManage && !a.primary && a.status === 'VERIFIED' ? <Button label={t('accounts.makePrimary')} compact variant="ghost" block={false} loading={primary.isPending && primary.variables === a.id} onPress={() => primary.mutate(a.id)} /> : undefined}
              />
            </View>
          ))
        )}
      </Card>
      {primary.isError ? <Banner tone="danger" body={errorMessage(primary.error, t)} /> : null}
      <Sheet
        visible={open}
        title={t('accounts.add')}
        onClose={() => setOpen(false)}
        closeLabel={t('common.close')}
        footer={
          <Button
            label={t('accounts.submit')}
            loading={add.isPending}
            onPress={() => {
              setTouched(true);
              if (Object.values(errs).some(Boolean)) return;
              add.mutate(
                { ...form, institution: form.institution.trim(), accountName: form.accountName.trim() },
                {
                  onSuccess: () => {
                    setOpen(false);
                    setForm(EMPTY);
                    setTouched(false);
                  },
                },
              );
            }}
          />
        }>
        <View style={{ gap: space[4] }}>
          <Segmented label={t('accounts.kind')} value={form.kind} onChange={(k) => setForm((f) => ({ ...f, kind: k }))} options={[{ value: 'BANK', label: t('accounts.bank') }, { value: 'MOBILE_MONEY', label: t('methods.MOBILE_MONEY') }]} />
          <TextField label={form.kind === 'BANK' ? t('accounts.bankName') : t('accounts.provider')} value={form.institution} onChangeText={(v) => setForm((f) => ({ ...f, institution: v }))} error={touched ? errs.institution : null} />
          <TextField label={t('accounts.accountName')} value={form.accountName} onChangeText={(v) => setForm((f) => ({ ...f, accountName: v }))} error={touched ? errs.accountName : null} helper={t('accounts.accountNameHelper')} />
          <TextField label={form.kind === 'BANK' ? t('accounts.accountNumber') : t('accounts.walletNumber')} keyboardType="number-pad" value={form.accountNumber} onChangeText={(v) => setForm((f) => ({ ...f, accountNumber: v }))} error={touched ? errs.accountNumber : null} />
          <Banner tone="pending" body={t('accounts.verificationNote')} />
          {add.isError ? <Banner tone="danger" body={errorMessage(add.error, t)} /> : null}
        </View>
      </Sheet>
    </Screen>
  );
}
