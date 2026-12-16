/** Masks an account identifier, keeping the last 4 characters: "0754123456" → "•••• 3456". */
export function maskIdentifier(value: string, visible = 4): string {
  const compact = value.replace(/\s/g, '');
  if (compact.length <= visible) return '•'.repeat(compact.length);
  return `•••• ${compact.slice(-visible)}`;
}

/** Masks an E.164 phone number: "+255754123456" → "+255 ••• ••• 456". */
export function maskPhone(e164: string): string {
  const m = /^(\+\d{3})(\d+)$/.exec(e164);
  if (!m) return maskIdentifier(e164, 3);
  const rest = m[2] ?? '';
  return `${m[1]} ••• ••• ${rest.slice(-3)}`;
}
