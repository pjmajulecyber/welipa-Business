import { ApiErrorCodeSchema, type ApiErrorCode } from './schemas/common';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details: Record<string, unknown>;

  constructor(code: ApiErrorCode, status = 0, message?: string, details: Record<string, unknown> = {}) {
    super(message ?? code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }

  /** True when retrying the same request might succeed (never true for money-moving POSTs without an idempotency key). */
  get transient(): boolean {
    return this.code === 'OFFLINE' || this.code === 'TIMEOUT' || this.code === 'PROVIDER_UNAVAILABLE' || this.code === 'SERVER_ERROR';
  }
}

export function toApiErrorCode(code: string): ApiErrorCode {
  const parsed = ApiErrorCodeSchema.safeParse(code);
  return parsed.success ? parsed.data : 'UNKNOWN';
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}
