import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReducedMotion } from '@/lib/useReducedMotion';
import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { IconButton } from './IconButton';

/** Bottom sheet. Slides up; appears instantly with reduced motion. Tapping the scrim closes it. */
export function Sheet({ visible, title, onClose, children, footer, closeLabel }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; closeLabel: string }) {
  const { colors, radius, space } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessible={false} onPress={onClose} style={{ flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' }}>
        <Animated.View entering={reduced ? undefined : SlideInDown.springify().damping(20)} exiting={reduced ? undefined : SlideOutDown.duration(180)} style={{ maxHeight: '88%', width: '100%', maxWidth: 640, alignSelf: 'center' }}>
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
        </Animated.View>
      </Pressable>
    </Modal>
  );
}
