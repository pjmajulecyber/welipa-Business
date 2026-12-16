import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { ApiProvider } from '@/api/ApiProvider';
import type { ApiClient } from '@/api/client';
import '@/i18n';
import { ThemeProvider } from '@/theme';

export async function renderWithProviders(ui: ReactElement, api: ApiClient) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } });
  return await render(
    <QueryClientProvider client={qc}>
      <ApiProvider client={api}>
        <ThemeProvider>{ui}</ThemeProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
}
