import { Decimal } from 'decimal.js';

/**
 * All money handling goes through this module. Amounts are decimal strings on the wire
 * and `Decimal` in code. Never use `number` for money.
 */

export { Decimal };

export type Currency = 'TZS' | 'KES' | 'UGX' | 'USD';

/** Minor-unit digits shown to customers. TZS, UGX and KES are shown without decimals in this app. */
const DISPLAY_DECIMALS: Record<string, number> = {
  TZS: 0,
  UGX: 0,
  KES: 0,
  USD: 2,
};

export function displayDecimals(currency: string): number {
  return DISPLAY_DECIMALS[currency] ?? 2;
}

const AMOUNT_RE = /^-?\d+(\.\d+)?$/;

/** True if `value` is a well-formed decimal string such as "50000" or "12.50". */
export function isDecimalString(value: string): boolean {
  return AMOUNT_RE.test(value);
}

export function toDecimal(value: Decimal | string): Decimal {
  if (value instanceof Decimal) return value;
  if (!isDecimalString(value)) throw new Error('Invalid decimal amount');
  return new Decimal(value);
}

export function add(a: Decimal | string, b: Decimal | string): Decimal {
  return toDecimal(a).plus(toDecimal(b));
}

export function sum(values: (Decimal | string)[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(toDecimal(v)), new Decimal(0));
}

export function compare(a: Decimal | string, b: Decimal | string): -1 | 0 | 1 {
  const r = toDecimal(a).comparedTo(toDecimal(b));
  return r < 0 ? -1 : r > 0 ? 1 : 0;
}

/** Serialise for the API: plain decimal string with the currency's display precision. */
export function toAmountString(value: Decimal | string, currency: string): string {
  return toDecimal(value).toFixed(displayDecimals(currency), Decimal.ROUND_HALF_UP);
}

function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export type FormatMoneyOptions = {
  /** Replace digits with dots, e.g. when the user has hidden balances. */
  hidden?: boolean;
  /** Prefix positive values with "+". */
  signed?: boolean;
  /** Omit the currency code. */
  bare?: boolean;
};

/**
 * The one formatter for money in the app.
 * formatMoney('50000', 'TZS') → "TZS 50,000"; formatMoney('12.5', 'USD') → "USD 12.50".
 */
export function formatMoney(amount: Decimal | string, currency: string, opts: FormatMoneyOptions = {}): string {
  if (opts.hidden) return opts.bare ? '••••••' : `${currency} ••••••`;
  const d = toDecimal(amount);
  const fixed = d.abs().toFixed(displayDecimals(currency), Decimal.ROUND_HALF_UP);
  const [intPart = '0', frac] = fixed.split('.');
  const body = frac ? `${groupThousands(intPart)}.${frac}` : groupThousands(intPart);
  const isZero = new Decimal(fixed).isZero();
  const sign = d.isNegative() && !isZero ? '-' : opts.signed && !isZero ? '+' : '';
  return opts.bare ? `${sign}${body}` : `${sign}${currency} ${body}`;
}

/** Digits only, for screen readers: "50,000" → read as a number, with the currency name spoken separately. */
export function formatAmountForSpeech(amount: Decimal | string, currency: string): string {
  return formatMoney(amount, currency, { bare: true }).replace(/,/g, '');
}

/**
 * Parse what the user typed into an amount field. Accepts digits, grouping commas and
 * (for currencies with decimals) one decimal point. Returns null when invalid.
 */
export function parseAmountInput(input: string, currency: string): Decimal | null {
  const cleaned = input.replace(/[\s,]/g, '');
  if (cleaned === '') return null;
  const decimals = displayDecimals(currency);
  const re = decimals === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`);
  if (!re.test(cleaned)) return null;
  return new Decimal(cleaned);
}
