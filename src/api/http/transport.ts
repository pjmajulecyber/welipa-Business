import { ApiError } from '../errors';
import { API_BASE_PATH, type Transport } from '../transport';

/**
 * Real HTTP transport. Ready to point at the backend once it exists:
 * set EXPO_PUBLIC_API_MODE=http and EXPO_PUBLIC_API_URL=https://api.example.com.
 *
 * Open items before production: multipart upload for /kyc/documents (currently JSON with a
 * local URI), certificate pinning, and request signing if the backend requires it.
 */
export function createHttpTransport(baseUrl: string, timeoutMs = 20_000): Transport {
  const root = baseUrl.replace(/\/$/, '') + API_BASE_PATH;
  return async (req) => {
    const url = new URL(root + req.path);
    Object.entries(req.query ?? {}).forEach(([k, v]) => {
      if (v !== undefined) url.searchParams.set(k, String(v));
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url.toString(), {
        method: req.method,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(req.headers ?? {}) },
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        signal: controller.signal,
      });
      const text = await res.text();
      let body: unknown = null;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
      }
      return { status: res.status, body };
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') throw new ApiError('TIMEOUT');
      throw new ApiError('OFFLINE');
    } finally {
      clearTimeout(timer);
    }
  };
}
