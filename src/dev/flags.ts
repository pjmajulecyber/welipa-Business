import { API_MODE, type ApiMode } from '@/api/config';

/**
 * Developer tools (demo sign-in shortcut, scenario switcher, data reset) exist only in a
 * development build running against the mock API. Never in production, never in http mode.
 */
export function devToolsEnabled(opts: { dev: boolean; apiMode: ApiMode }): boolean {
  return opts.dev && opts.apiMode === 'mock';
}

export const DEV_TOOLS_ENABLED = devToolsEnabled({ dev: typeof __DEV__ !== 'undefined' && __DEV__, apiMode: API_MODE });
