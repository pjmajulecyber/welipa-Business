import { Image } from 'react-native';

/** Placeholder Welipa mark generated from assets/branding/welipa-mark.svg. */
export function BrandMark({ size = 64 }: { size?: number }) {
  return <Image source={require('../../assets/branding/welipa-mark.png')} style={{ width: size, height: size }} accessibilityIgnoresInvertColors accessible={false} />;
}
