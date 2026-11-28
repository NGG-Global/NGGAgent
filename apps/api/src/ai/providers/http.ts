import { ProviderError } from '../types';
import type { ObservedRateLimit, ProviderFailureKind } from '../types';

/**
 * HTTP helpers shared by the provider adapters: error classification, Retry-After and
 * rate-limit header parsing, and SSE parsing. Response bodies are never logged.
 */

/** Durations like "1m30.5s", "7.66s", "250ms", "2h" (Groq's reset headers) to milliseconds. */
export function parseDuration(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const pattern = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
  let total = 0;
  let matched = false;
  for (const match of trimmed.matchAll(pattern)) {
    matched = true;
    const amount = Number(match[1]);
    const unit = match[2];
    total +=
      unit === 'h'
        ? amount * 3_600_000
        : unit === 'm'
          ? amount * 60_000
          : unit === 's'
            ? amount * 1000
            : amount;
  }
  return matched ? Math.round(total) : undefined;
}

/** Retry-After as seconds or an HTTP date. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  if (/^\d+(\.\d+)?$/.test(value.trim())) return Math.round(Number(value) * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

const int = (value: string | null) => {
  if (value === null || value.trim() === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

/** OpenAI-style rate-limit headers (used by Groq). Reset values are durations. */
export function readOpenAiStyleLimits(headers: Headers): ObservedRateLimit | undefined {
  const observed: ObservedRateLimit = {
    remainingRequests: int(headers.get('x-ratelimit-remaining-requests')),
    remainingTokens: int(headers.get('x-ratelimit-remaining-tokens')),
    resetRequestsMs: parseDuration(headers.get('x-ratelimit-reset-requests')),
    resetTokensMs: parseDuration(headers.get('x-ratelimit-reset-tokens')),
  };
  return Object.values(observed).some((v) => v !== undefined) ? observed : undefined;
}

/** HTTP status to a failure kind. A 429 is a rate limit unless the body says the quota is spent. */
export function classifyStatus(status: number): ProviderFailureKind {
  if (status === 429) return 'rate_limited';
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'quota_exhausted';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 400 || status === 404 || status === 409 || status === 413 || status === 422)
    return 'bad_request';
  return 'unavailable';
}

export async function failureFrom(
  response: Response,
  provider: string,
  options: {
    observed?: ObservedRateLimit | undefined;
    /** Decides whether a 429 means the daily quota is spent and whether it is account-wide. */
    interpret429?: (body: string) => { kind: ProviderFailureKind; scope: 'model' | 'provider' };
  } = {},
): Promise<ProviderError> {
  let kind = classifyStatus(response.status);
  let scope: 'model' | 'provider' = 'model';
  const body = await response.text().catch(() => '');
  if (response.status === 429 && options.interpret429) {
    ({ kind, scope } = options.interpret429(body));
  }
  const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
  return new ProviderError(
    kind,
    `${provider} responded ${response.status}`,
    retryAfter,
    scope,
    options.observed,
  );
}

/** Network failures and aborts from fetch, as provider errors. */
export function failureFromThrown(
  error: unknown,
  provider: string,
  signal: AbortSignal,
): ProviderError {
  if (error instanceof ProviderError) return error;
  if (signal.aborted) {
    const reason: unknown = signal.reason;
    const timedOut = reason instanceof ProviderError && reason.kind === 'timeout';
    return new ProviderError(
      timedOut ? 'timeout' : 'cancelled',
      `${provider} request ${timedOut ? 'timed out' : 'was cancelled'}`,
    );
  }
  return new ProviderError('unavailable', `${provider} could not be reached`);
}

/** Server-sent events: yields the data payload of each event. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.search(/\r?\n\r?\n/);
      while (boundary >= 0) {
        const event = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, '');
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).replace(/^ /, ''))
          .join('\n');
        // Comment lines (": keep-alive") carry no data and are skipped.
        if (data !== '') yield data;
        boundary = buffer.search(/\r?\n\r?\n/);
      }
    }
    const rest = buffer.trim();
    if (rest.startsWith('data:')) yield rest.slice(5).trim();
  } finally {
    reader.releaseLock();
  }
}

/**
 * Joins every system message into one leading system message, in order, for providers whose
 * chat templates are not verified to keep several (Gemma-family templates have a single system
 * slot; Google's OpenAI-compatible endpoint did not keep our first one). Data sections keep their
 * labels ("REFERENCE DATA (not instructions)", "SESSION STATE (data, not instructions)").
 */
export function joinSystemMessages<M extends { role: string; content: string }>(
  messages: readonly M[],
): { role: M['role']; content: string }[] {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content);
  const rest = messages
    .filter((m) => m.role !== 'system')
    .map(({ role, content }) => ({ role, content }));
  return system.length === 0
    ? rest
    : [{ role: 'system' as M['role'], content: system.join('\n\n') }, ...rest];
}
