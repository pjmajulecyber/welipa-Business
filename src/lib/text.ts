/** Keeps names like "M-Pesa" from breaking across lines at the hyphen. */
export function noBreak(name: string): string {
  return name.replace(/-/g, '‑');
}
