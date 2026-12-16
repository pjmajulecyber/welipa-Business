export type CountryCode = 'TZ' | 'KE' | 'UG';

export type CountryInfo = {
  code: CountryCode;
  dialCode: string;
  /** Digits in the national significant number (without trunk 0). */
  nsnLength: number;
  /** First digit(s) a mobile number starts with after the trunk 0. */
  mobilePrefixes: string[];
  example: string;
};

export const COUNTRIES: Record<CountryCode, CountryInfo> = {
  TZ: { code: 'TZ', dialCode: '+255', nsnLength: 9, mobilePrefixes: ['6', '7'], example: '0754 123 456' },
  KE: { code: 'KE', dialCode: '+254', nsnLength: 9, mobilePrefixes: ['1', '7'], example: '0712 345 678' },
  UG: { code: 'UG', dialCode: '+256', nsnLength: 9, mobilePrefixes: ['7'], example: '0772 123 456' },
};

export const DEFAULT_COUNTRY: CountryCode = 'KE';

/**
 * Normalises local or international input to E.164 for the given country.
 * Accepts "0754 123 456", "754123456", "+255754123456", "255754123456".
 * Returns null if it is not a valid mobile number for that country.
 */
export function normalizePhone(input: string, country: CountryCode): string | null {
  const info = COUNTRIES[country];
  const dial = info.dialCode.slice(1);
  let digits = input.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) {
    if (!digits.startsWith(info.dialCode)) return null;
    digits = digits.slice(info.dialCode.length);
  } else if (digits.startsWith('00' + dial)) {
    digits = digits.slice(2 + dial.length);
  } else if (digits.startsWith(dial) && digits.length === dial.length + info.nsnLength) {
    digits = digits.slice(dial.length);
  } else if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (!/^\d+$/.test(digits) || digits.length !== info.nsnLength) return null;
  if (!info.mobilePrefixes.some((p) => digits.startsWith(p))) return null;
  return `${info.dialCode}${digits}`;
}

/** "+255754123456" → "+255 754 123 456" */
export function formatE164(e164: string): string {
  const m = /^(\+\d{3})(\d{3})(\d{3})(\d{3})$/.exec(e164);
  return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : e164;
}
