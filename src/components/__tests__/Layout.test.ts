import { cellWidth, columnsFor } from '@/components/Layout';

describe('responsive grid maths', () => {
  it('fits as many columns as the minimum width allows, capped by maxColumns', () => {
    expect(columnsFor(328, 150, 12, 4)).toBe(2); // 360 phone
    expect(columnsFor(358, 150, 12, 4)).toBe(2); // 390 phone
    expect(columnsFor(672, 150, 12, 4)).toBe(4); // tablet
    expect(columnsFor(1136, 150, 12, 4)).toBe(4);
    expect(columnsFor(100, 150, 12, 4)).toBe(1); // never zero columns
    expect(columnsFor(0, 150, 12, 4)).toBe(1);
  });

  it('balances rows instead of leaving one orphan', () => {
    expect(columnsFor(1136, 150, 12, 6, 6)).toBe(6); // one row of six
    expect(columnsFor(700, 150, 12, 6, 6)).toBe(3); // fits 4 → 3 + 3, not 4 + 2
    expect(columnsFor(672, 150, 12, 4, 5)).toBe(3); // 3 + 2
    expect(columnsFor(500, 150, 12, 3, 4)).toBe(2); // 2 + 2, not 3 + 1
    expect(columnsFor(1136, 150, 12, 4, 2)).toBe(2); // never more columns than items
  });

  it('cells plus gaps never exceed the container, even with fractional widths', () => {
    for (const width of [327.5, 328, 358, 672.25, 1177.75, 1178]) {
      for (const cols of [1, 2, 3, 4, 6]) {
        const w = cellWidth(Math.round(width), cols, 12); // onLayout reports rounded pixels
        expect(w * cols + 12 * (cols - 1)).toBeLessThanOrEqual(width);
      }
    }
  });
});
