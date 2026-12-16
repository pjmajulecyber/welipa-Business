import type { TFunction } from 'i18next';

const pad = (n: number) => String(n).padStart(2, '0');

export function formatTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function formatDate(d: Date, t: TFunction, now: Date = new Date()): string {
  const months = t('time.months', { returnObjects: true }) as unknown as string[];
  const base = `${d.getDate()} ${months[d.getMonth()] ?? ''}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** "just now", "5 min ago", "2 hours ago", "yesterday at 14:30", "12 Dec at 09:05". */
export function formatRelative(iso: string, t: TFunction, now: Date = new Date()): string {
  const d = new Date(iso);
  const diffMin = Math.floor((now.getTime() - d.getTime()) / 60000);
  if (diffMin < 1) return t('time.justNow');
  if (diffMin < 60) return t('time.minutesAgo', { count: diffMin });
  if (sameDay(d, now) && diffMin < 12 * 60) return t('time.hoursAgo', { count: Math.floor(diffMin / 60) });
  if (sameDay(d, now)) return t('time.onDate', { date: t('time.today').toLowerCase(), time: formatTime(d) });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return t('time.yesterdayAt', { time: formatTime(d) });
  return t('time.onDate', { date: formatDate(d, t, now), time: formatTime(d) });
}

/** Local calendar day key, e.g. "2026-12-15". */
export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Today", "Yesterday" or "12 Dec". */
export function dayLabel(iso: string, t: TFunction, now: Date = new Date()): string {
  const key = dayKey(iso);
  if (key === dayKey(now.toISOString())) return t('time.today');
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (key === dayKey(y.toISOString())) return t('time.yesterday');
  return formatDate(new Date(iso), t, now);
}

const MS_MIN = 60_000;

/** Business day "YYYY-MM-DD" for a timestamp in a fixed-offset zone (EAT = +180). */
export function businessDayKey(iso: string | number, offsetMinutes = 180): string {
  const t = typeof iso === 'number' ? iso : Date.parse(iso);
  const d = new Date(t + offsetMinutes * MS_MIN);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Epoch ms of local midnight for a business day key. */
export function businessDayStart(key: string, offsetMinutes = 180): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) - offsetMinutes * MS_MIN;
}

/** Adds whole days to a day key. */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/** "HH:MM" in the business time zone. */
export function businessTime(iso: string, offsetMinutes = 180): string {
  const d = new Date(Date.parse(iso) + offsetMinutes * MS_MIN);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** "14 Dec" / "14 Dec 2025" from a day key. */
export function formatDayKey(key: string, t: TFunction, now: Date = new Date()): string {
  const [y, m, d] = key.split('-').map(Number);
  const months = t('time.months', { returnObjects: true }) as unknown as string[];
  const base = `${d} ${months[(m ?? 1) - 1] ?? ''}`;
  return y === now.getFullYear() ? base : `${base} ${y}`;
}
