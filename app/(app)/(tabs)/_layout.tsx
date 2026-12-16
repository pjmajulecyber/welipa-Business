import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';

import { isApiError } from '@/api/errors';
import { AppText, useLayout } from '@/components';
import { useMerchant, usePermissions } from '@/features/me/hooks';
import { useTheme } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

const ICONS: Record<string, [IconName, IconName]> = {
  index: ['grid', 'grid-outline'],
  payments: ['wallet', 'wallet-outline'],
  transactions: ['receipt', 'receipt-outline'],
  business: ['storefront', 'storefront-outline'],
  profile: ['person-circle', 'person-circle-outline'],
};

export default function TabsLayout() {
  const { t } = useTranslation();
  const theme = useTheme();
  const merchant = useMerchant();
  const perms = usePermissions();
  // Desktop widths get a side rail instead of a stretched bottom bar.
  const { isExpanded } = useLayout();

  if (merchant.isError && isApiError(merchant.error) && merchant.error.code === 'NOT_FOUND') return <Redirect href="/setup" />;

  const showPayments = !perms.loaded || perms.can('ACCEPT_PAYMENTS') || perms.can('MANAGE_PAYMENT_LINKS');
  const showTx = !perms.loaded || perms.seesTransactions;
  const showBusiness =
    !perms.loaded ||
    (['MANAGE_BRANCHES', 'MANAGE_TEAM', 'VIEW_SETTLEMENTS', 'RECONCILE', 'VIEW_REPORTS', 'MANAGE_DEVICES', 'MANAGE_BUSINESS'] as const).some((p) => perms.can(p));

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        // Calm navigation: switching tabs is immediate.
        animation: 'none',
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.muted,
        tabBarPosition: isExpanded ? 'left' : 'bottom',
        tabBarVariant: isExpanded ? 'material' : 'uikit',
        tabBarStyle: isExpanded
          ? { backgroundColor: theme.colors.surface, borderRightColor: theme.colors.line, paddingTop: theme.space[4], minWidth: 96 }
          : { backgroundColor: theme.colors.surface, borderTopColor: theme.colors.line, minHeight: 62, paddingTop: 4 },
        tabBarActiveBackgroundColor: isExpanded ? theme.colors.primarySoft : undefined,
        tabBarItemStyle: isExpanded ? { borderRadius: theme.radius.control, marginHorizontal: theme.space[2], marginVertical: 2 } : undefined,
        // Tab labels keep a fixed size (like native tab bars); AppText marks that for the layout audit.
        tabBarLabel: ({ color, children }) => (
          <AppText allowFontScaling={false} weight="semibold" style={{ color: String(color), fontSize: isExpanded ? 13 : 11, lineHeight: isExpanded ? 18 : 14, textAlign: 'center' }}>
            {children}
          </AppText>
        ),
        tabBarAllowFontScaling: false,
        tabBarIcon: ({ focused, color }) => {
          const pair = ICONS[route.name] ?? ICONS.index;
          return <Ionicons name={(focused ? pair?.[0] : pair?.[1]) ?? 'ellipse'} size={23} color={String(color)} />;
        },
      })}>
      <Tabs.Screen name="index" options={{ title: t('tabs.home') }} />
      <Tabs.Screen name="payments" options={{ title: t('tabs.payments'), href: showPayments ? undefined : null }} />
      <Tabs.Screen name="transactions" options={{ title: t('tabs.transactions'), href: showTx ? undefined : null }} />
      <Tabs.Screen name="business" options={{ title: t('tabs.business'), href: showBusiness ? undefined : null }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile') }} />
    </Tabs>
  );
}
