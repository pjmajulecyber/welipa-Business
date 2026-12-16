import { View } from 'react-native';

import { AppText } from '@/components';
import { monoFont, useTheme } from '@/theme';

import type { PaperWidth, ReceiptRow } from './model';

/** On-screen widths of the slip, proportional to the paper roll. */
const SLIP_WIDTH: Record<PaperWidth, number> = { 58: 312, 80: 408 };

/**
 * The POS receipt as a printed slip: white paper, near-black monospace text, thin dashed
 * dividers. Paper stays white in dark mode, as a real slip would.
 */
export function PosReceipt({ rows, width, label }: { rows: ReceiptRow[]; width: PaperWidth; label: string }) {
  const { colors, space, radius } = useTheme();
  const size = width === 58 ? 13 : 14;
  const text = (bold?: boolean, extra = 0) => ({ fontFamily: monoFont, fontSize: size + extra, lineHeight: Math.round((size + extra) * 1.45), fontWeight: bold ? ('700' as const) : ('400' as const) });
  return (
    <View
      accessibilityLabel={label}
      testID="pos-receipt"
      style={{
        alignSelf: 'center',
        width: '100%',
        maxWidth: SLIP_WIDTH[width],
        backgroundColor: colors.receiptPaper,
        borderWidth: 1,
        borderColor: colors.receiptLine,
        borderRadius: radius.surface,
        paddingHorizontal: width === 58 ? space[3] : space[5],
        paddingVertical: space[5],
        gap: 2,
      }}>
      {rows.map((r, i) => {
        switch (r.kind) {
          case 'divider':
            return <View key={i} style={{ borderTopWidth: 1, borderStyle: 'dashed', borderColor: colors.receiptLine, marginVertical: space[2] }} />;
          case 'space':
            return <View key={i} style={{ height: space[2] }} />;
          case 'pair':
          case 'total':
            return (
              <View key={i} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space[3], marginVertical: r.kind === 'total' ? space[1] : 0 }}>
                <AppText style={[text(r.kind === 'total', r.kind === 'total' ? 2 : 0), { color: r.kind === 'total' ? colors.receiptInk : colors.receiptMuted }]}>{r.kind === 'pair' ? `${r.label}:` : r.label}</AppText>
                <AppText style={[text(r.kind === 'total', r.kind === 'total' ? 2 : 0), { color: colors.receiptInk, textAlign: 'right', flexShrink: 1 }]}>{r.value}</AppText>
              </View>
            );
          default: {
            const bold = r.kind !== 'center' || !!r.bold;
            const extra = r.kind === 'title' ? 3 : 0;
            return (
              <AppText key={i} accessibilityRole={r.kind === 'title' || r.kind === 'heading' ? 'header' : undefined} style={[text(bold, extra), { color: colors.receiptInk, textAlign: 'center', letterSpacing: r.kind === 'banner' ? 1 : 0 }]}>
                {r.text}
              </AppText>
            );
          }
        }
      })}
    </View>
  );
}
