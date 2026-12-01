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
  /** Keeps one conversation on one model while it stays healthy (consistent character voice). */
  affinityKey?: string;
  /** Language of the expected output; routing prefers models rated for it. */
  language?: 'he' | 'en';
  /**
   * The messages contain only NGG's own content (a creator rehearsing a fictional simulation).
   * Without it, a request is treated as carrying participants' text and is routed only to
   * providers that neither train on nor review content (`mayReceiveParticipantText`).
   */
  nggAuthored?: boolean;
  /**
   * Non-sensitive routing hints for in-process use (e.g. the mock provider).
   * Adapters must never forward metadata to an external provider.
   */
  metadata?: Readonly<Record<string, string | number | boolean>>;
}

/** A request bound to one approved model, as an adapter receives it. */
export interface ModelRequest extends ChatRequest {
  model: string;
  /** Reasoning effort for models that think before answering (from the model allowlist). */
  reasoning?: 'off' | 'low' | 'medium' | 'high' | undefined;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

/** Rate-limit state reported by trusted provider headers, normalised. */
export interface ObservedRateLimit {
  remainingRequests?: number | undefined;
  remainingTokens?: number | undefined;
  resetRequestsMs?: number | undefined;
  resetTokensMs?: number | undefined;
}

export interface ProviderOutput {
  text: string;
  model: string;
  /** True when the text was not produced by a language model. */
  simulated: boolean;
  usage?: TokenUsage | undefined;
  observed?: ObservedRateLimit | undefined;
  finishReason?: string | undefined;
}

export interface ChatResult extends ProviderOutput {
  provider: ProviderId;
  attempts: number;
  /** True if the conversation moved to another compatible model because its own was unavailable. */
  failover?: boolean;
}

export type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; usage?: TokenUsage | undefined; finishReason?: string | undefined };

/** What a provider adapter can do. Shown to administrators; used by routing. */
export interface ProviderCapabilities {
  multiTurn: boolean;
  systemInstructions: boolean;
  streaming: boolean;
  jsonOutput: 'schema' | 'object' | 'none';
  usageReporting: boolean;
  rateLimitHeaders: boolean;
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
  readonly capabilities: ProviderCapabilities;
  generate(request: ModelRequest, signal: AbortSignal): Promise<ProviderOutput>;
  stream?(request: ModelRequest, signal: AbortSignal): AsyncIterable<StreamEvent>;
}

export type ProviderFailureKind =
  | 'rate_limited'
  | 'quota_exhausted'
  | 'unavailable'
  | 'timeout'
  | 'invalid_response'
  | 'rejected'
  | 'auth'
  | 'bad_request'
  | 'cancelled';

export class ProviderError extends Error {
  override readonly name = 'ProviderError';

  constructor(
    readonly kind: ProviderFailureKind,
    message: string,
    /** Provider-supplied wait time, e.g. from a Retry-After header. */
    readonly retryAfterMs?: number,
    /** Whether the limit is the whole account's rather than one model's. */
    readonly scope: 'model' | 'provider' = 'model',
    readonly observed?: ObservedRateLimit,
  ) {
    super(message);
  }
}
