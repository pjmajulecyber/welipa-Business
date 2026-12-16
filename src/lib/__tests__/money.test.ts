import { add, Decimal, formatAmountForSpeech, formatMoney, isDecimalString, parseAmountInput, sum, toAmountString } from '../money';

describe('formatMoney', () => {
  it('shows TZS without decimals and with grouping', () => {
    expect(formatMoney('50000', 'TZS')).toBe('TZS 50,000');
    expect(formatMoney('1250000', 'TZS')).toBe('TZS 1,250,000');
    expect(formatMoney('0', 'TZS')).toBe('TZS 0');
  });
  it('rounds half up for display, never through floats', () => {
    expect(formatMoney('999.5', 'TZS')).toBe('TZS 1,000');
    expect(formatMoney('0.1', 'USD')).toBe('USD 0.10');
    expect(formatMoney(new Decimal('0.1').plus('0.2'), 'USD')).toBe('USD 0.30');
  });
  it('shows USD with two decimals', () => {
    expect(formatMoney('820.5', 'USD')).toBe('USD 820.50');
  });
  it('handles negative, signed and hidden', () => {
    expect(formatMoney('-5000', 'TZS')).toBe('-TZS 5,000');
    expect(formatMoney('5000', 'TZS', { signed: true })).toBe('+TZS 5,000');
    expect(formatMoney('5000', 'TZS', { hidden: true })).toBe('TZS ••••••');
    expect(formatMoney('5000', 'TZS', { bare: true })).toBe('5,000');
  });
  it('handles very large amounts exactly', () => {
    expect(formatMoney('123456789012345678', 'TZS')).toBe('TZS 123,456,789,012,345,678');
  });
  it('rejects non-decimal strings', () => {
    expect(() => formatMoney('1e5', 'TZS')).toThrow();
    expect(() => formatMoney('abc', 'TZS')).toThrow();
    expect(isDecimalString('12.50')).toBe(true);
    expect(isDecimalString('12.')).toBe(false);
  });
  it('produces speech-friendly digits', () => {
    expect(formatAmountForSpeech('50000', 'TZS')).toBe('50000');
  });
});

describe('arithmetic', () => {
  it('adds without floating point error', () => {
    expect(add('0.1', '0.2').toString()).toBe('0.3');
    expect(sum(['245300', '1250000', '2500']).toString()).toBe('1497800');
    expect(sum([]).toString()).toBe('0');
  });
  it('serialises with currency precision', () => {
    expect(toAmountString('50000', 'TZS')).toBe('50000');
    expect(toAmountString('12.5', 'USD')).toBe('12.50');
  });
});

describe('parseAmountInput', () => {
  it('accepts grouped whole TZS amounts', () => {
    expect(parseAmountInput('50,000', 'TZS')?.toString()).toBe('50000');
    expect(parseAmountInput(' 1 000 ', 'TZS')?.toString()).toBe('1000');
  });
  it('rejects decimals for TZS and junk', () => {
    expect(parseAmountInput('100.5', 'TZS')).toBeNull();
    expect(parseAmountInput('-5', 'TZS')).toBeNull();
    expect(parseAmountInput('', 'TZS')).toBeNull();
    expect(parseAmountInput('12a', 'TZS')).toBeNull();
  });
  it('allows up to two decimals for USD', () => {
    expect(parseAmountInput('12.50', 'USD')?.toString()).toBe('12.5');
    expect(parseAmountInput('12.505', 'USD')).toBeNull();
  });
});
