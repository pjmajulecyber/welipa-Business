import { redact } from '../logger';
import { maskIdentifier, maskPhone } from '../mask';
import { formatE164, normalizePhone } from '../phone';

describe('normalizePhone', () => {
  it.each([
    ['0754 123 456', 'TZ', '+255754123456'],
    ['754123456', 'TZ', '+255754123456'],
    ['+255 754 123 456', 'TZ', '+255754123456'],
    ['255754123456', 'TZ', '+255754123456'],
    ['0712345678', 'KE', '+254712345678'],
    ['0772123456', 'UG', '+256772123456'],
  ] as const)('%s (%s) → %s', (input, cc, out) => {
    expect(normalizePhone(input, cc)).toBe(out);
  });
  it.each([
    ['0254123456', 'TZ'],
    ['07541234', 'TZ'],
    ['+254712345678', 'TZ'],
    ['abc', 'TZ'],
  ] as const)('rejects %s for %s', (input, cc) => {
    expect(normalizePhone(input, cc)).toBeNull();
  });
  it('formats E.164 for display', () => {
    expect(formatE164('+255754123456')).toBe('+255 754 123 456');
  });
});

describe('masking', () => {
  it('keeps only the last four of an identifier', () => {
    expect(maskIdentifier('0150123456789')).toBe('•••• 6789');
  });
  it('masks phone numbers', () => {
    expect(maskPhone('+255754123456')).toBe('+255 ••• ••• 456');
  });
});

describe('logger redaction', () => {
  it('removes phone numbers, tokens and secrets', () => {
    const out = redact('call +255754123456 with Bearer abc.def-123 {"refreshToken":"xyz","pin":"1234"}');
    expect(out).not.toContain('754123456');
    expect(out).not.toContain('abc.def-123');
    expect(out).not.toContain('xyz');
    expect(out).not.toContain('1234');
  });
});
