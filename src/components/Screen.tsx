import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { DemoBadge } from './DemoBadge';
import { IconButton } from './IconButton';
import { OfflineBanner } from './States';

type Props = {
  title?: string;
  headerRight?: ReactNode;
  children: ReactNode;
  /** Sticky area at the bottom (main actions within thumb reach). */
  footer?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  scroll?: boolean;
  /** Show a back button. `true` goes back in the stack; a function overrides it. */
  back?: boolean | (() => void);
  /** Hide the offline banner (e.g. on screens that work offline). */
  hideOffline?: boolean;
};

export function Screen({ title, headerRight, children, footer, onRefresh, refreshing = false, scroll = true, back, hideOffline }: Props) {
  const { colors, space } = useTheme();
  const router = useRouter();
  const { t } = useTranslation();
  const onBack = typeof back === 'function' ? back : () => (router.canGoBack() ? router.back() : router.replace('/'));
  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: back ? space[2] : space[4], paddingTop: space[2], minHeight: 56 }}>
      {back ? <IconButton icon="arrow-back" label={t('common.back')} onPress={onBack} /> : null}
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
        {title ? (
          <AppText variant="title" accessibilityRole="header">
            {title}
          </AppText>
        ) : null}
        <DemoBadge />
      </View>
      {headerRight}
    </View>
  );
  const body = (
    <View style={{ gap: space[4], padding: space[4], paddingTop: space[2] }}>
      {hideOffline ? null : <OfflineBanner />}
      {children}
    </View>
  );
  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {header}
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: space[8] }}
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined}>
          {body}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{body}</View>
      )}
      {footer ? <View style={{ padding: space[4], gap: space[2], borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.surface }}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
