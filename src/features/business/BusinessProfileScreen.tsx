import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Merchant } from '@/api/schemas';
import { AppText, Banner, Button, Card, DetailRow, LoadingRows, Screen, SectionHeader, TextField } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { useMerchant } from '../me/hooks';
import { useUpdateMerchant } from './hooks';

export function BusinessProfileScreen() {
  const { t } = useTranslation();
  const merchant = useMerchant();
  if (!merchant.data) {
    return (
      <Screen title={t('business.profile')} back>
        <LoadingRows rows={5} />
      </Screen>
    );
  }
  return <ProfileForm m={merchant.data} />;
}

function ProfileForm({ m }: { m: Merchant }) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const update = useUpdateMerchant();
  const [form, setForm] = useState({ tradingName: m.tradingName, registrationNumber: m.registrationNumber ?? '', taxId: m.taxId ?? '', address: m.address, city: m.city, contactEmail: m.contactEmail ?? '' });
  const [saved, setSaved] = useState(false);
  const nameErr = form.tradingName.trim().length < 2 ? t('setup.required') : null;
  const set = (k: keyof typeof form) => (v: string) => {
    setSaved(false);
    setForm((f) => ({ ...f, [k]: v }));
  };
  return (
    <Screen
      title={t('business.profile')}
      back
      footer={
        <Button
          label={saved ? t('common.saved') : t('common.save')}
          icon={saved ? 'checkmark' : undefined}
          loading={update.isPending}
          disabled={!!nameErr}
          onPress={() =>
            update.mutate(
              { tradingName: form.tradingName.trim(), registrationNumber: form.registrationNumber.trim(), taxId: form.taxId.trim(), address: form.address.trim(), city: form.city.trim(), contactEmail: form.contactEmail.trim() || null },
              { onSuccess: () => setSaved(true) },
            )
          }
        />
      }>
      <Card style={{ gap: space[1] }}>
        <DetailRow label={t('setup.legalName')} value={m.legalName} />
        <DetailRow label={t('business.owner')} value={m.ownerName} />
        <DetailRow label={t('business.country')} value={`${t(`phone.countries.${m.country}`)} · ${m.currency} · ${m.timeZone}`} />
        <DetailRow label={t('business.categoryLabel')} value={t(`business.category.${m.category}`)} />
      </Card>
      <AppText variant="meta" color="muted">
        {t('business.legalLocked')}
      </AppText>
      <SectionHeader title={t('business.editable')} />
      <TextField label={t('setup.tradingName')} value={form.tradingName} onChangeText={set('tradingName')} error={nameErr} />
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <TextField label={t('business.regNo')} value={form.registrationNumber} onChangeText={set('registrationNumber')} autoCapitalize="characters" />
        </View>
        <View style={{ flex: 1 }}>
          <TextField label={t('business.kraPin')} value={form.taxId} onChangeText={set('taxId')} autoCapitalize="characters" />
        </View>
      </View>
      <TextField label={t('setup.address')} value={form.address} onChangeText={set('address')} />
      <TextField label={t('setup.city')} value={form.city} onChangeText={set('city')} />
      <TextField label={t('business.email')} value={form.contactEmail} onChangeText={set('contactEmail')} keyboardType="email-address" autoCapitalize="none" />
      {update.isError ? <Banner tone="danger" body={errorMessage(update.error, t)} /> : null}
    </Screen>
  );
}
