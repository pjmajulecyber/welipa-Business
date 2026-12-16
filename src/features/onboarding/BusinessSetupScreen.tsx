import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { BusinessCategory, CreateMerchantRequest } from '@/api/schemas';
import { AppText, Banner, BrandMark, Button, Chip, Screen, TextField } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { useCreateMerchant } from '../business/hooks';

const CATEGORIES: BusinessCategory[] = ['RETAIL', 'SUPERMARKET', 'RESTAURANT', 'PHARMACY', 'HOTEL', 'ECOMMERCE', 'SERVICES', 'OTHER'];

/** First run after sign-up: the business behind this owner. Verification (KYB) follows from the Business tab. */
export function BusinessSetupScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const create = useCreateMerchant();
  const [f, setF] = useState<CreateMerchantRequest>({ legalName: '', tradingName: '', category: 'RETAIL', country: 'KE', city: 'Nairobi', address: '', ownerFirstName: '', ownerLastName: '' });
  const [touched, setTouched] = useState(false);
  const req = (v: string, min = 2) => (v.trim().length < min ? t('setup.required') : null);
  const errs = { ownerFirstName: req(f.ownerFirstName, 1), ownerLastName: req(f.ownerLastName, 1), legalName: req(f.legalName), tradingName: req(f.tradingName), city: req(f.city), address: req(f.address) };
  const set = (k: keyof CreateMerchantRequest) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const submit = () => {
    setTouched(true);
    if (Object.values(errs).some(Boolean)) return;
    create.mutate({ ...f, legalName: f.legalName.trim(), tradingName: f.tradingName.trim(), city: f.city.trim(), address: f.address.trim(), ownerFirstName: f.ownerFirstName.trim(), ownerLastName: f.ownerLastName.trim() });
  };
  const e = (k: keyof typeof errs) => (touched ? errs[k] : null);
  return (
    <Screen eyebrow={t('setup.eyebrow')} title={t('setup.title')} footer={<Button label={t('setup.create')} loading={create.isPending} onPress={submit} />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        <BrandMark size={40} />
        <AppText color="muted" style={{ flex: 1 }}>
          {t('setup.intro')}
        </AppText>
      </View>
      <AppText variant="subheading">{t('setup.you')}</AppText>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <TextField label={t('team.firstName')} value={f.ownerFirstName} onChangeText={set('ownerFirstName')} error={e('ownerFirstName')} autoComplete="given-name" />
        </View>
        <View style={{ flex: 1 }}>
          <TextField label={t('team.lastName')} value={f.ownerLastName} onChangeText={set('ownerLastName')} error={e('ownerLastName')} autoComplete="family-name" />
        </View>
      </View>
      <AppText variant="subheading">{t('setup.business')}</AppText>
      <TextField label={t('setup.legalName')} value={f.legalName} onChangeText={set('legalName')} error={e('legalName')} helper={t('setup.legalHelper')} />
      <TextField label={t('setup.tradingName')} value={f.tradingName} onChangeText={set('tradingName')} error={e('tradingName')} helper={t('setup.tradingHelper')} />
      <View style={{ gap: space[2] }}>
        <AppText weight="semibold">{t('business.categoryLabel')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {CATEGORIES.map((c) => (
            <Chip key={c} label={t(`business.category.${c}`)} selected={f.category === c} onPress={() => setF((s) => ({ ...s, category: c }))} />
          ))}
        </View>
      </View>
      <View style={{ gap: space[2] }}>
        <AppText weight="semibold">{t('business.country')}</AppText>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Chip label={t('phone.countries.KE')} selected onPress={() => undefined} icon="checkmark" />
        </View>
        <AppText variant="meta" color="muted">
          {t('setup.tzSoon')}
        </AppText>
      </View>
      <TextField label={t('setup.city')} value={f.city} onChangeText={set('city')} error={e('city')} />
      <TextField label={t('setup.address')} value={f.address} onChangeText={set('address')} error={e('address')} helper={t('setup.addressHelper')} />
      <Banner tone="info" icon="shield-checkmark-outline" body={t('setup.kybNext')} />
      {create.isError ? <Banner tone="danger" body={errorMessage(create.error, t)} /> : null}
    </Screen>
  );
}
