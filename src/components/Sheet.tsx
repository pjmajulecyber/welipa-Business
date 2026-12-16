import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { IconButton } from './IconButton';

/** Bottom sheet. Appears immediately (no slide). Tapping the scrim closes it. */
export function Sheet({ visible, title, onClose, children, footer, closeLabel }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; closeLabel: string }) {
  const { colors, radius, space } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessible={false} onPress={onClose} style={{ flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' }}>
        <View style={{ maxHeight: '88%', width: '100%', maxWidth: 640, alignSelf: 'center' }}>
          <Pressable accessible={false} onPress={() => undefined} accessibilityViewIsModal style={{ backgroundColor: colors.surface, borderTopLeftRadius: radius.hero, borderTopRightRadius: radius.hero, paddingBottom: Math.max(insets.bottom, space[4]) }}>
            <View style={{ alignItems: 'center', paddingTop: space[2] }}>
              <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.line }} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space[5], paddingRight: space[2], paddingTop: space[2] }}>
              <AppText variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
                {title}
              </AppText>
              <IconButton icon="close" label={closeLabel} onPress={onClose} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space[5], paddingTop: space[2], gap: space[4] }}>
              {children}
            </ScrollView>
            {footer ? <View style={{ paddingHorizontal: space[5], gap: space[2] }}>{footer}</View> : null}
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}
