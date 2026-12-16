import { Children, isValidElement, useState, type ReactNode } from 'react';
import { useWindowDimensions, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { layout, useTheme } from '@/theme';

import { AppText } from './AppText';
import { SectionHeader } from './SectionHeader';

export type Breakpoint = 'compact' | 'medium' | 'expanded';

export function breakpointFor(width: number): Breakpoint {
  return width >= layout.expanded ? 'expanded' : width >= layout.medium ? 'medium' : 'compact';
}

/** Window-based breakpoint and the page margin that goes with it. */
export function useLayout() {
  const { width } = useWindowDimensions();
  const bp = breakpointFor(width);
  return { width, bp, margin: layout.margin[bp], isCompact: bp === 'compact', isExpanded: bp === 'expanded' };
}

/**
 * How many columns of at least `minItemWidth` fit in `width`, with `gap` between them. With
 * `items`, rows are balanced: 6 items that fit 4 across become 3 + 3, never 4 + 2.
 */
export function columnsFor(width: number, minItemWidth: number, gap: number, maxColumns: number, items?: number) {
  if (width <= 0) return 1;
  const fit = Math.max(1, Math.min(maxColumns, Math.floor((width + gap) / (minItemWidth + gap))));
  if (!items || items <= fit) return items ? Math.max(1, Math.min(fit, items)) : fit;
  const rows = Math.ceil(items / fit);
  return Math.ceil(items / rows);
}

/**
 * Cell width for `columns` columns, rounded down with 1px of slack: onLayout reports whole pixels
 * while the real box can be fractional (1177.75 reported as 1178), and a row that is 0.25px too wide
 * would wrap its last cell.
 */
export function cellWidth(width: number, columns: number, gap: number) {
  return Math.max(0, Math.floor(((width - 1 - gap * (columns - 1)) / columns) * 100) / 100);
}

type GridProps = {
  children: ReactNode;
  /** Narrowest a cell may get before the grid drops a column. */
  minItemWidth?: number;
  maxColumns?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/**
 * Responsive grid: measures its own width, computes the column count from `minItemWidth`, and gives
 * every cell the same width and every cell in a row the same height (cells stretch to the row).
 * Items keep their natural height from content; nothing is absolutely positioned.
 * Use this for every group of tiles instead of ad-hoc flex-wrap rows.
 */
export function Grid({ children, minItemWidth = 160, maxColumns = 4, gap = layout.gridGap, style, accessibilityLabel }: GridProps) {
  const win = useLayout();
  const [measured, setMeasured] = useState(0);
  // Before the first layout pass, estimate from the window so the first frame is already close.
  const width = measured || Math.min(win.width - win.margin * 2, layout.wide);
  const items = Children.toArray(children);
  const columns = columnsFor(width, minItemWidth, gap, maxColumns, items.length);
  const w = cellWidth(width, columns, gap);
  const onLayout = (e: LayoutChangeEvent) => {
    const next = e.nativeEvent.layout.width;
    if (Math.abs(next - measured) >= 1) setMeasured(next);
  };
  return (
    <View onLayout={onLayout} accessibilityLabel={accessibilityLabel} style={[{ flexDirection: 'row', flexWrap: 'wrap', gap, alignItems: 'stretch' }, style]}>
      {items.map((child, i) => (
        <View key={isValidElement(child) && child.key != null ? child.key : i} style={{ width: w, minWidth: 0 }}>
          {child}
        </View>
      ))}
    </View>
  );
}

/**
 * An open page section: heading (with optional action and description) and its content, separated
 * from neighbours by whitespace instead of a card.
 */
export function Section({ title, description, actionLabel, onAction, children, gap }: { title?: string; description?: string; actionLabel?: string; onAction?: () => void; children: ReactNode; gap?: number }) {
  const { space } = useTheme();
  return (
    <View style={{ gap: gap ?? space[3], flexGrow: 1 }}>
      {title ? (
        <View style={{ gap: space[1] }}>
          <SectionHeader title={title} actionLabel={actionLabel} onAction={onAction} />
          {description ? (
            <AppText variant="meta" color="muted">
              {description}
            </AppText>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}
