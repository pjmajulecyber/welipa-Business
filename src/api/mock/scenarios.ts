/** Dev-only scenarios that change how the simulated providers behave. */
export const SCENARIOS = [
  'success',
  'customer_declined',
  'insufficient_funds',
  'timeout_pending',
  'duplicate_callback',
  'provider_unavailable',
  'card_declined',
  'kyb_restricted',
  'offline',
  'session_expired',
] as const;

export type Scenario = (typeof SCENARIOS)[number];

export const DEFAULT_SCENARIO: Scenario = 'success';
