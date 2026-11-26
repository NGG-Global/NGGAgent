import type { ApiErrorCode } from '@ngg/shared';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

const STATUS_BY_CODE: Record<ApiErrorCode, ContentfulStatusCode> = {
  bad_request: 400,
  validation_failed: 422,
  not_found: 404,
  payload_too_large: 413,
  forbidden: 403,
  rate_limited: 429,
  ai_unavailable: 503,
  not_implemented: 501,
  internal_error: 500,
};

export interface ValidationIssue {
  path: string;
  message: string;
}

/** An error that is safe to show to API clients. Anything else becomes a generic 500. */
export class AppError extends Error {
  override readonly name = 'AppError';

  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly issues?: readonly ValidationIssue[],
  ) {
    super(message);
  }

  get status(): ContentfulStatusCode {
    return STATUS_BY_CODE[this.code];
  }
}
