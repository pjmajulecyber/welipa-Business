import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Role } from '@/api/schemas';
import { AppText, Banner, Button, Chip, ChoiceList, Screen, TextField } from '@/components';
import { BUSINESS_WIDE_ROLES } from '@/domain/roles';
import { errorMessage } from '@/lib/errorMessage';
import { normalizePhone } from '@/lib/phone';
import { useTheme } from '@/theme';

import { useInvite } from '../business/hooks';
import { useBranches, usePermissions } from '../me/hooks';

type InviteRole = Exclude<Role, 'OWNER'>;
export const INVITABLE: InviteRole[] = ['CASHIER', 'BRANCH_MANAGER', 'ACCOUNTANT', 'ADMIN'];

export function InviteScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const branches = useBranches();
  const perms = usePermissions();
  const invite = useInvite();
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('CASHIER');
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [touched, setTouched] = useState(false);
  const wide = BUSINESS_WIDE_ROLES.includes(role);
  const e164 = normalizePhone(phone, 'KE');
  const errors = {
    first: first.trim() ? null : t('team.firstRequired'),
    last: last.trim() ? null : t('team.lastRequired'),
    phone: e164 ? null : t('errors.INVALID_PHONE'),
    email: email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? t('team.emailInvalid') : null,
    branches: !wide && branchIds.length === 0 ? t('team.branchRequired') : null,
  };
  const roles = INVITABLE.filter((r) => r !== 'ADMIN' || perms.role === 'OWNER');

  const submit = async () => {
    setTouched(true);
    if (Object.values(errors).some(Boolean) || !e164) return;
    const e = await invite.mutateAsync({ firstName: first.trim(), lastName: last.trim(), phone: e164, email: email.trim() || null, role, branchIds: wide ? [] : branchIds }).catch(() => null);
    if (e) router.replace(`/team/${e.id}`);
  };

  return (
    <Screen title={t('team.invite')} back footer={<Button label={t('team.sendInvite')} icon="paper-plane-outline" loading={invite.isPending} onPress={() => void submit()} />}>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <TextField label={t('team.firstName')} value={first} onChangeText={setFirst} autoComplete="given-name" error={touched ? errors.first : null} />
        </View>
        <View style={{ flex: 1 }}>
          <TextField label={t('team.lastName')} value={last} onChangeText={setLast} autoComplete="family-name" error={touched ? errors.last : null} />
        </View>
      </View>
      <TextField label={t('team.phone')} prefix={<AppText color="muted">+254</AppText>} keyboardType="phone-pad" value={phone} onChangeText={setPhone} error={touched ? errors.phone : null} helper={t('team.phoneHelper')} />
      <TextField label={t('team.email')} keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} error={touched ? errors.email : null} />
      <ChoiceList label={t('team.role')} value={role} onChange={setRole} choices={roles.map((r) => ({ value: r, label: t(`roles.${r}`), description: t(`roles.desc.${r}`) }))} />
      {!wide ? (
        <View style={{ gap: space[2] }}>
          <AppText weight="semibold">{t('team.branches')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {branches.data?.map((b) => (
              <Chip key={b.id} label={b.name} selected={branchIds.includes(b.id)} onPress={() => setBranchIds((ids) => (ids.includes(b.id) ? ids.filter((x) => x !== b.id) : role === 'CASHIER' ? [b.id] : [...ids, b.id]))} />
            ))}
          </View>
          {touched && errors.branches ? (
            <AppText variant="meta" color="danger">
              {errors.branches}
            </AppText>
          ) : (
            <AppText variant="meta" color="muted">
              {role === 'CASHIER' ? t('team.cashierOneBranch') : t('team.managerBranches')}
            </AppText>
          )}
        </View>
      ) : (
        <Banner tone="info" body={t('team.wideAccess')} />
      )}
      {invite.isError ? <Banner tone="danger" body={errorMessage(invite.error, t)} /> : null}
    </Screen>
  );
}
