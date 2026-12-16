import { QueryClient } from '@tanstack/react-query';

import { isApiError } from '@/api/errors';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 24 * 60 * 60_000,
        retry: (count, error) => (isApiError(error) ? error.transient && count < 2 : count < 1),
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      },
      // Money-moving mutations are never retried automatically.
      mutations: { retry: false },
    },
  });
}
