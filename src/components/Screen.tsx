import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { DemoBadge } from './DemoBadge';
import { IconButton } from './IconButton';
import { useLayout } from './Layout';
import { OfflineBanner } from './States';

/** Content column width for forms and details (dashboards and lists use `layout.wide`). */
export const MAX_WIDTH = 720;

type Props = {
  /** Small line above the title (e.g. business or branch name). */
  eyebrow?: string;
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
  /** `wide` for dashboards, lists and reports; `narrow` (default) for forms and detail pages. */
  width?: 'wide' | 'narrow';
  /** Replaces the default header (the dashboard's business header). */
  header?: ReactNode;
};

export function Screen({ eyebrow, title, headerRight, children, footer, onRefresh, refreshing = false, scroll = true, back, hideOffline, width = 'narrow', header: customHeader }: Props) {
  const { colors, space, layout } = useTheme();
  const { margin } = useLayout();
  const router = useRouter();
  const { t } = useTranslation();
  const maxWidth = width === 'wide' ? layout.wide + margin * 2 : MAX_WIDTH + margin * 2;
  const column = { width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: margin } as const;
  const onBack = typeof back === 'function' ? back : () => (router.canGoBack() ? router.back() : router.replace('/'));
  const header = customHeader ? (
    <View style={[column, { paddingTop: space[2], paddingBottom: space[1] }]}>{customHeader}</View>
  ) : (
    <View style={[column, { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingTop: space[2], paddingBottom: space[1], minHeight: 64 }]}>
      {back ? <IconButton icon="arrow-back" label={t('common.back')} onPress={onBack} /> : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: space[2], rowGap: space[1] }}>
          {eyebrow ? (
            <AppText variant="meta" weight="semibold" color="muted" style={{ flexShrink: 1 }}>
              {eyebrow}
            </AppText>
          ) : null}
          <DemoBadge />
        </View>
        {title ? (
          <AppText variant="title" accessibilityRole="header">
            {title}
          </AppText>
        ) : null}
      </View>
      {headerRight}
    </View>
  );
  const body = (
    <View style={[column, { gap: layout.sectionGap, paddingTop: space[3] }]}>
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
          contentContainerStyle={{ paddingBottom: space[10] }}
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined}>
          {body}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{body}</View>
      )}
      {footer ? (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.surface }}>
          <View style={[column, { paddingVertical: space[4], gap: space[2] }]}>{footer}</View>
        </View>
      ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
