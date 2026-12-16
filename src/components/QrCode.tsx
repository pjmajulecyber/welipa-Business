import qrGenerator from 'qrcode-generator';
import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

/**
 * Renders a QR payload exactly as received. The payload (KE-QR, TANQR or other) is built by the
 * backend's scheme integration; the app never edits it. Always dark-on-white for scanners.
 */
export function QrCode({ value, size = 240, label }: { value: string; size?: number; label: string }) {
  const { path, count } = useMemo(() => {
    const qr = qrGenerator(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c},${r}h1v1h-1z`;
    return { path: d, count: n };
  }, [value]);
  const quiet = 3;
  const total = count + quiet * 2;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={`${-quiet} ${-quiet} ${total} ${total}`} aria-hidden>
        <Rect x={-quiet} y={-quiet} width={total} height={total} fill="#FFFFFF" rx={2} />
        <Path d={path} fill="#17131C" />
      </Svg>
    </View>
  );
}
