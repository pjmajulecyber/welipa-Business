import { useTranslation } from 'react-i18next';
import { Modal, View } from 'react-native';

import { AppText, Button, Grid, IconBadge } from '@/components';
import { useTheme } from '@/theme';

/**
 * One-time explanation of the Tap to Pay demo, shown the first time a merchant opens it on this
 * device. Both buttons acknowledge it; the acknowledgement is stored with the demo state so the
 * notice never comes back during normal use. Static: dialogs do not animate.
 */
export function DemoNotice({ visible, onAcknowledge }: { visible: boolean; onAcknowledge: () => void }) {
  const { t } = useTranslation();
  const { colors, radius, space } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onAcknowledge}>
      <View style={{ flex: 1, backgroundColor: colors.scrim, justifyContent: 'center', alignItems: 'center', padding: space[6] }}>
        <View
          testID="demo-notice"
          accessibilityViewIsModal
          accessibilityRole="alert"
          style={{ width: '100%', maxWidth: 400, backgroundColor: colors.surface, borderRadius: radius.surface, padding: space[6], gap: space[4] }}>
          <View style={{ alignItems: 'center', gap: space[3] }}>
            <IconBadge icon="flask-outline" size={48} />
            <AppText variant="heading" align="center" accessibilityRole="header">
              {t('tapDemo.noticeTitle')}
            </AppText>
            <AppText color="muted" align="center">
              {t('tapDemo.noticeBody')}
            </AppText>
          </View>
          <Grid minItemWidth={120} maxColumns={2} gap={space[2]}>
            <View key="got">
              <Button label={t('tapDemo.noticeGotIt')} variant="secondary" onPress={onAcknowledge} />
            </View>
            <View key="continue">
              <Button label={t('tapDemo.noticeContinue')} onPress={onAcknowledge} />
            </View>
          </Grid>
        </View>
      </View>
    </Modal>
  );
}
