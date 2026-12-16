import type { mockControl, Scenario } from '@/api/mock/control';

/**
 * The one place outside src/api that may reach the mock backend: developer tools only.
 * Loaded lazily so production and http builds never pull the mock in. Callers must check
 * DEV_TOOLS_ENABLED first.
 */
export function devControl(): typeof mockControl {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('@/api/mock/control') as typeof import('@/api/mock/control')).mockControl;
}

export function devScenarios(): readonly Scenario[] {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('@/api/mock/scenarios') as typeof import('@/api/mock/scenarios')).SCENARIOS;
}

export type { Scenario };
