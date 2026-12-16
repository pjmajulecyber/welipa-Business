import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Banner, Button, Chip, Screen, TextField } from '@/components';
import { errorMessage } from '@/lib/errorMessage';
import { compare, parseAmountInput, toAmountString } from '@/lib/money';
import { normalizePhone } from '@/lib/phone';
import { useTheme } from '@/theme';

import { useActiveBranch, useBranches, useCapabilities, useMerchant } from '../me/hooks';
import { useIdempotencyKey } from '../payments/hooks';
import { useCreateLink } from './hooks';

const EXPIRY = [
  { hours: 24, key: 'links.exp24h' },
  { hours: 72, key: 'links.exp3d' },
  { hours: 168, key: 'links.exp7d' },
  { hours: 720, key: 'links.exp30d' },
] as const;

export function NewLinkScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const params = useLocalSearchParams<{ amount?: string; description?: string }>();
  const merchant = useMerchant();
  const active = useActiveBranch();
  const branches = useBranches();
  const caps = useCapabilities(active.id);
  const currency = merchant.data?.currency ?? 'KES';
  const [amount, setAmount] = useState(params.amount?.split('.')[0] ?? '');
  const [description, setDescription] = useState(params.description ?? '');
  const [branchId, setBranchId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [hours, setHours] = useState(72);
  const [touched, setTouched] = useState(false);
  const create = useCreateLink();
  const bId = branchId ?? active.id;
  const parsed = parseAmountInput(amount, currency);
  const limits = caps.data?.limits;
  const amountErr = !parsed ? t('links.amountInvalid') : limits && (compare(parsed, limits.minAmount) < 0 || compare(parsed, limits.maxAmount) > 0) ? t('errors.LIMIT_EXCEEDED') : null;
  const descErr = description.trim().length < 2 ? t('links.descRequired') : null;
  const e164 = phone ? normalizePhone(phone, 'KE') : null;
  const phoneErr = phone && !e164 ? t('errors.INVALID_PHONE') : null;
  const req = parsed && bId ? { amount: toAmountString(parsed, currency), currency, description: description.trim(), branchId: bId, customerName: customerName.trim() || null, customerPhone: e164, expiresInHours: hours } : null;
  const key = useIdempotencyKey(JSON.stringify(req));
  const linkCap = caps.data?.methods.find((m) => m.method === 'PAYMENT_LINK');

  const submit = async () => {
    setTouched(true);
    if (!req || amountErr || descErr || phoneErr) return;
    const l = await create.mutateAsync({ req, key }).catch(() => null);
    if (l) router.replace(`/links/${l.id}`);
  };

  return (
    <Screen title={t('links.new')} back footer={<Button label={t('links.create')} icon="link-outline" loading={create.isPending} disabled={linkCap ? !linkCap.available : false} onPress={() => void submit()} />}>
      {linkCap && !linkCap.available ? <Banner tone="neutral" body={t(`availability.${linkCap.reason ?? 'NOT_APPROVED'}`)} /> : null}
      <TextField label={t('links.amount')} prefix={<AppText color="muted">{currency}</AppText>} keyboardType="number-pad" value={amount} onChangeText={setAmount} error={touched ? amountErr : null} autoFocus={!amount} />
      <TextField label={t('links.description')} placeholder={t('links.descPlaceholder')} value={description} onChangeText={setDescription} maxLength={140} error={touched ? descErr : null} />
      {(branches.data?.length ?? 0) > 1 ? (
        <View style={{ gap: space[2] }}>
          <AppText weight="semibold">{t('links.branch')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {branches.data?.map((b) => (
              <Chip key={b.id} label={b.name} selected={bId === b.id} onPress={() => setBranchId(b.id)} />
            ))}
          </View>
        </View>
      ) : null}
      <View style={{ gap: space[2] }}>
        <AppText weight="semibold">{t('links.expiry')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {EXPIRY.map((e) => (
            <Chip key={e.hours} label={t(e.key)} selected={hours === e.hours} onPress={() => setHours(e.hours)} />
          ))}
        </View>
      </View>
      <AppText variant="subheading">{t('links.customerOptional')}</AppText>
      <TextField label={t('links.customerName')} value={customerName} onChangeText={setCustomerName} autoComplete="name" />
      <TextField label={t('links.customerPhone')} prefix={<AppText color="muted">+254</AppText>} keyboardType="phone-pad" value={phone} onChangeText={setPhone} error={phoneErr} helper={t('links.phoneHelper')} />
      {create.isError ? <Banner tone="danger" body={errorMessage(create.error, t)} /> : null}
    </Screen>
  );
}
