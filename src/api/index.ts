import type { ApiClient } from './client';
import { API_MODE, API_URL } from './config';
import { createApiClient, type TokenStore } from './createClient';
import { createHttpTransport } from './http/transport';
import { secureTokenStore } from './tokenStore';
import type { Transport } from './transport';

export type { ApiClient } from './client';
export { ApiError, isApiError } from './errors';
export { IS_MOCK, API_MODE } from './config';

function selectTransport(): Transport {
  if (API_MODE === 'http') return createHttpTransport(API_URL);
  // Loaded lazily so the mock is not bundled into code paths that don't need it.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createMockTransport } = require('./mock/transport') as typeof import('./mock/transport');
  return createMockTransport();
}

export function buildApiClient(opts: { onSessionExpired?: () => void; tokens?: TokenStore; transport?: Transport } = {}): ApiClient {
  return createApiClient({
    transport: opts.transport ?? selectTransport(),
    tokens: opts.tokens ?? secureTokenStore,
    onSessionExpired: opts.onSessionExpired,
  });
}
