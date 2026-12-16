/**
 * The only logger the app uses. It redacts anything that looks like a phone number,
 * token or account reference, and is silent in production builds.
 */

const REDACTIONS: [RegExp, string][] = [
  [/\+?\d[\d\s-]{7,}\d/g, '[number]'],
  [/(bearer\s+)[\w.-]+/gi, '$1[token]'],
  [/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]'],
  [/("?(?:token|accessToken|refreshToken|accountRef|phone|msisdn|pin|password|otp|passcode)"?\s*[:=]\s*)("[^"]*"|[^\s,}]+)/gi, '$1[redacted]'],
];

export function redact(input: string): string {
  return REDACTIONS.reduce((acc, [re, rep]) => acc.replace(re, rep), input);
}

function emit(level: 'warn' | 'error', message: string, detail?: unknown) {
  if (!__DEV__) return;
  let extra = '';
  if (detail instanceof Error) extra = detail.message;
  else if (detail !== undefined) {
    try {
      extra = JSON.stringify(detail);
    } catch {
      extra = String(detail);
    }
  }
  const line = redact(extra ? `${message} ${extra}` : message);
  if (level === 'error') console.error(line);
  else console.warn(line);
}

export const logger = {
  warn: (message: string, detail?: unknown) => emit('warn', message, detail),
  error: (message: string, detail?: unknown) => emit('error', message, detail),
};
