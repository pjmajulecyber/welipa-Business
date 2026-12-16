import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { BranchInput, PaymentMethod } from '@/api/schemas';
import { AppText, Banner, Button, Card, Chip, Divider, LoadingRows, Screen, TextField, ToggleRow } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { useBranch, useSaveBranch } from '../business/hooks';
import { employeeName, useEmployees } from '../me/hooks';
import { methodLabel } from '../payments/names';

const METHODS: PaymentMethod[] = ['MOBILE_MONEY', 'CARD_SOFTPOS', 'QR', 'PAYMENT_LINK'];
const EMPTY: BranchInput = { name: '', address: '', city: 'Nairobi', phone: null, managerId: null, enabledMethods: ['MOBILE_MONEY', 'QR', 'PAYMENT_LINK'], status: 'ACTIVE' };

export function BranchFormScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useBranch(id);
  const b = existing.data;
  if (id && !b) {
    return (
      <Screen title={t('branches.edit')} back>
        <LoadingRows rows={4} />
      </Screen>
    );
  }
  const initial: BranchInput = b ? { name: b.name, address: b.address, city: b.city, phone: b.phone, managerId: b.managerId, enabledMethods: b.enabledMethods, status: b.status } : EMPTY;
  return <BranchForm id={id} initial={initial} />;
}

function BranchForm({ id, initial }: { id?: string; initial: BranchInput }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const employees = useEmployees();
  const save = useSaveBranch(id);
  const [form, setForm] = useState<BranchInput>(initial);
  const [touched, setTouched] = useState(false);

  const managers = (employees.data ?? []).filter((e) => (e.role === 'BRANCH_MANAGER' || e.role === 'OWNER' || e.role === 'ADMIN') && e.status === 'ACTIVE');
  const err = {
    name: form.name.trim().length < 2 ? t('branches.nameRequired') : null,
    address: form.address.trim().length < 2 ? t('branches.addressRequired') : null,
    city: form.city.trim().length < 2 ? t('branches.cityRequired') : null,
  };
  const submit = async () => {
    setTouched(true);
    if (err.name || err.address || err.city) return;
    const b = await save.mutateAsync({ ...form, name: form.name.trim(), address: form.address.trim(), city: form.city.trim(), phone: form.phone?.trim() || null }).catch(() => null);
    if (b) router.replace(`/branches/${b.id}`);
  };
  const toggleMethod = (m: PaymentMethod, on: boolean) => setForm((f) => ({ ...f, enabledMethods: on ? [...f.enabledMethods, m] : f.enabledMethods.filter((x) => x !== m) }));

  return (
    <Screen title={id ? t('branches.edit') : t('branches.add')} back footer={<Button label={t('common.save')} loading={save.isPending} onPress={() => void submit()} />}>
      <TextField label={t('branches.name')} value={form.name} onChangeText={(v) => setForm((f) => ({ ...f, name: v }))} error={touched ? err.name : null} autoFocus={!id} />
      <TextField label={t('branches.address')} value={form.address} onChangeText={(v) => setForm((f) => ({ ...f, address: v }))} error={touched ? err.address : null} />
      <TextField label={t('branches.city')} value={form.city} onChangeText={(v) => setForm((f) => ({ ...f, city: v }))} error={touched ? err.city : null} />
      <TextField label={t('branches.phone')} value={form.phone ?? ''} onChangeText={(v) => setForm((f) => ({ ...f, phone: v }))} keyboardType="phone-pad" />
      <View style={{ gap: space[2] }}>
        <AppText weight="semibold">{t('branches.manager')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Chip label={t('branches.noManager')} selected={!form.managerId} onPress={() => setForm((f) => ({ ...f, managerId: null }))} />
          {managers.map((e) => (
            <Chip key={e.id} label={employeeName(e)} selected={form.managerId === e.id} onPress={() => setForm((f) => ({ ...f, managerId: e.id }))} />
          ))}
        </View>
      </View>
      <AppText variant="subheading">{t('branches.methods')}</AppText>
      <Card padded={false}>
        {METHODS.map((m, i) => (
          <View key={m}>
            {i > 0 ? <Divider /> : null}
            <ToggleRow label={methodLabel(m, t)} description={t(`branches.methodHelp.${m}`)} value={form.enabledMethods.includes(m)} onChange={(on) => toggleMethod(m, on)} />
          </View>
        ))}
      </Card>
      <AppText variant="meta" color="muted">
        {t('branches.methodsNote')}
      </AppText>
      {id ? (
        <Card padded={false}>
          <ToggleRow label={t('branches.activeToggle')} description={t('branches.activeHelp')} value={form.status === 'ACTIVE'} onChange={(on) => setForm((f) => ({ ...f, status: on ? 'ACTIVE' : 'INACTIVE' }))} />
        </Card>
      ) : null}
      {save.isError ? <Banner tone="danger" body={errorMessage(save.error, t)} /> : null}
    </Screen>
  );
}
