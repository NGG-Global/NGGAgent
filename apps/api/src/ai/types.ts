import type { AiPurpose, DataClassification, ProviderId, ProviderKind } from '@ngg/shared';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Provider-neutral request. Engines build it; the gateway routes it; adapters translate it. */
export interface ChatRequest {
  purpose: AiPurpose;
  messages: readonly ChatMessage[];
  dataClassification: DataClassification;
  responseFormat: 'text' | 'json';
  maxOutputTokens: number;
  temperature: number;
  /** Keeps one conversation on one provider while it stays healthy (consistent character voice). */
  affinityKey?: string;
  /**
   * Non-sensitive routing hints for in-process use (e.g. the mock provider).
   * Adapters must never forward metadata to an external provider.
   */
  metadata?: Readonly<Record<string, string | number | boolean>>;
}

export interface ProviderOutput {
  text: string;
  model: string;
  /** True when the text was not produced by a language model. */
  simulated: boolean;
}

export interface ChatResult extends ProviderOutput {
  provider: ProviderId;
  attempts: number;
}

/**
 * Every adapter must be free to call. `costTier` is a literal type so a paid adapter
 * cannot be registered without changing this contract, and the gateway re-checks it at runtime.
 */
export interface AIProvider {
  readonly id: ProviderId;
  readonly kind: ProviderKind;
  readonly costTier: 'free';
  readonly approvedDataClasses: readonly DataClassification[];
  generate(request: ChatRequest, signal: AbortSignal): Promise<ProviderOutput>;
}

export type ProviderFailureKind =
  'rate_limited' | 'quota_exhausted' | 'unavailable' | 'timeout' | 'invalid_response' | 'rejected';

export class ProviderError extends Error {
  override readonly name = 'ProviderError';

  constructor(
    readonly kind: ProviderFailureKind,
    message: string,
    /** Provider-supplied wait time, e.g. from a Retry-After header. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}
