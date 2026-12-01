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
  unauthenticated: 401,
  invalid_credentials: 401,
  no_app_access: 403,
  auth_unavailable: 503,
  database_unavailable: 503,
  conflict: 409,
  capacity_exceeded: 503,
  ai_paused: 503,
  unsupported_media_type: 415,
  storage_unavailable: 503,
  access_code_required: 401,
  access_code_invalid: 403,
  access_code_locked: 429,
  sign_in_required: 401,
  not_member: 403,
  link_full: 503,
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
