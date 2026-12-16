import type { ReactNode } from 'react';
import { Pressable, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Wrapper kept for layout compatibility. Ordinary pages do not animate in: content appears
 * immediately. (The only prominent animation in the app is the payment success confirmation.)
 */
export function Reveal({ children, style }: { children: ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={style}>{children}</View>;
}

/** Pressable tile with an immediate pressed state (slight dim), no scaling or springs. */
export function PressableScale({ children, style, disabled, ...rest }: Omit<PressableProps, 'style' | 'children'> & { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable disabled={disabled} style={({ pressed }) => [style, pressed ? { opacity: 0.75 } : null, disabled ? { opacity: 0.5 } : null]} {...rest}>
      {children}
    </Pressable>
  );
}
