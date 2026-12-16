import type { Market } from '@/api/schemas';

/**
 * Per-market settings. Screens read formatting and phone rules from here; what can actually be
 * accepted always comes from the backend's capabilities, never from this file.
 */
export type MarketConfig = {
  code: Market;
  currency: 'KES' | 'TZS';
  timeZone: string;
  /** East Africa Time has no daylight saving, so a fixed offset is exact for both markets. */
  utcOffsetMinutes: number;
  dialCode: string;
  qrScheme: 'KE_QR' | 'TANQR';
  /** Mobile money providers expected in this market. Availability comes from capabilities. */
  mobileMoney: { id: string; name: string }[];
  launch: 'live' | 'pilot' | 'planned';
};

export const MARKETS: Record<Market, MarketConfig> = {
  KE: {
    code: 'KE',
    currency: 'KES',
    timeZone: 'Africa/Nairobi',
    utcOffsetMinutes: 180,
    dialCode: '+254',
    qrScheme: 'KE_QR',
    mobileMoney: [
      { id: 'mpesa-ke', name: 'M-Pesa' },
      { id: 'airtel-ke', name: 'Airtel Money' },
      { id: 'tkash-ke', name: 'T-Kash' },
    ],
    launch: 'pilot',
  },
  TZ: {
    code: 'TZ',
    currency: 'TZS',
    timeZone: 'Africa/Dar_es_Salaam',
    utcOffsetMinutes: 180,
    dialCode: '+255',
    qrScheme: 'TANQR',
    mobileMoney: [
      { id: 'mpesa-tz', name: 'M-Pesa' },
      { id: 'airtel-tz', name: 'Airtel Money' },
      { id: 'halopesa-tz', name: 'HaloPesa' },
      { id: 'mixx-tz', name: 'Mixx by Yas' },
    ],
    launch: 'planned',
  },
};

export const DEFAULT_MARKET: Market = 'KE';

export function marketOf(code: string | undefined | null): MarketConfig {
  return code === 'TZ' ? MARKETS.TZ : MARKETS.KE;
}
