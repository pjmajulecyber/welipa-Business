import { Modal, Pressable, View } from 'react-native';

import { useTheme } from '@/theme';

import { AppText } from './AppText';
import { Button } from './Button';

/** Cross-platform confirmation (RN Alert does not work on web). */
export function ConfirmDialog({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel,
  destructive,
  loading,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { colors, radius, space } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onCancel}>
      <Pressable accessible={false} onPress={onCancel} style={{ flex: 1, backgroundColor: colors.scrim, justifyContent: 'center', padding: space[6] }}>
        <Pressable accessible={false} onPress={() => undefined} accessibilityViewIsModal style={{ backgroundColor: colors.surface, borderRadius: radius.surface, padding: space[6], gap: space[4] }}>
          <AppText variant="heading" accessibilityRole="header">
            {title}
          </AppText>
          <AppText>{body}</AppText>
          <View style={{ gap: space[2] }}>
            <Button label={confirmLabel} variant={destructive ? 'danger' : 'primary'} loading={loading} onPress={onConfirm} />
            <Button label={cancelLabel} variant="secondary" disabled={loading} onPress={onCancel} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
