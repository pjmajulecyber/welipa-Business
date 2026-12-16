export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type TransportRequest = {
  method: HttpMethod;
  /** Path below /api/v1, e.g. "/accounts/abc". */
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
};

export type TransportResponse = {
  status: number;
  body: unknown;
};

/**
 * A transport moves a request to a backend and returns the raw JSON. It throws ApiError
 * with code OFFLINE or TIMEOUT when no response was received. It never inspects bodies.
 */
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export const API_BASE_PATH = '/api/v1';
