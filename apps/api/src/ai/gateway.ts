import type { ModelPreference, ProviderId } from '@ngg/shared';
import type { CoordinatorCore, DenyReason, Priority, ReserveResult } from './coordinator/core';
import { routeCandidates } from './router';
import type { RoutedCandidate } from './router';
import { backoffMs, sleep } from './retry';
import type { ModelProfile } from './settings';
import { ProviderError } from './types';
import type { AIProvider, ChatRequest, ChatResult, ProviderFailureKind } from './types';

/** What the gateway needs from the coordinator (a Durable Object stub or the core itself). */
export type CoordinatorClient = Pick<
  CoordinatorCore,
  | 'reserve'
  | 'commit'
  | 'status'
  | 'setKillSwitch'
  | 'resetCooldowns'
  | 'jobSubmit'
  | 'jobGet'
  | 'jobClaim'
  | 'jobRelease'
  | 'jobFinish'
>;

export interface GatewayOptions {
  providers: readonly AIProvider[];
  /** Approved models. The mock provider uses a built-in profile. */
  models?: readonly ModelProfile[];
  /** Preferred provider order. Providers not listed are never used. */
  order: readonly ProviderId[];
  /** Required for every provider except the local mock. */
  coordinator?: CoordinatorClient | undefined;
  timeoutMs: number;
  /** Model attempts per request, including failover (bounded). */
  maxAttempts?: number;
  /** How long a request may wait in the coordinator's queue for capacity. */
  queueWaitMs?: number;
  /** Upper bound applied to every request, whatever the engine asks for. */
  maxOutputTokensCeiling?: number;
  random?: () => number;
}

export interface GenerateOptions {
  /** Output check. A rejected output counts as a provider failure and triggers failover. */
  accept?: (text: string) => boolean;
  priority?: Priority;
  /** Fairness unit: a participant session or a creator. */
  sessionKey?: string;
  /** Idempotency: duplicates of the same request reuse the first result. */
  requestKey?: string;
  budgetKeys?: readonly string[];
  preference?: ModelPreference;
  /** Client disconnect or caller cancellation. */
  signal?: AbortSignal;
  /** Overrides the queue wait for this request (e.g. 0 for jobs that are retried by the client). */
  waitMs?: number;
  /** Restricts routing to these model keys (connection tests of one provider). */
  onlyModels?: readonly string[];
}

export interface AttemptRecord {
  provider: ProviderId;
  failure: ProviderFailureKind;
}

export type UnavailableReason = DenyReason | 'all_failed' | 'no_model' | 'no_coordinator';

export class GatewayUnavailableError extends Error {
  override readonly name = 'GatewayUnavailableError';

  constructor(
    message: string,
    readonly attempts: readonly AttemptRecord[],
    readonly reason: UnavailableReason = 'all_failed',
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

const MOCK_PROFILE: ModelProfile = {
  key: 'mock:ngg-mock-deterministic-v1',
  provider: 'ollama',
  model: 'ngg-mock-deterministic-v1',
  purposes: ['roleplay', 'evaluation'],
  hebrew: 'strong',
  tier: 'standard',
  contextTokens: 1_000_000,
  maxOutputTokens: 4096,
  json: true,
  limits: {},
};

/** Failures after which another attempt cannot help or would waste quota. */
const FINAL: ReadonlySet<ProviderFailureKind> = new Set(['bad_request', 'cancelled']);
/** Failures worth a short pause before the next attempt (transient upstream trouble). */
const BACK_OFF: ReadonlySet<ProviderFailureKind> = new Set(['unavailable', 'timeout']);

interface StoredResult {
  text: string;
  model: string;
  provider: ProviderId;
  simulated: boolean;
  usage?: ChatResult['usage'];
}

/**
 * Routes provider-neutral requests to approved, free models.
 *
 * External providers are called only after the coordinator has reserved capacity atomically,
 * and every outcome is reported back so quotas, cooldowns, circuits and latency stay correct
 * across all Worker isolates. Without a coordinator only the deterministic mock runs: per-instance
 * memory is never treated as quota state. When verified capacity is not available the gateway
 * fails closed with a reason and a retry time; it never falls back to a paid service.
 */
export class AIGateway {
  private readonly providers: ReadonlyMap<ProviderId, AIProvider>;

  constructor(private readonly options: GatewayOptions) {
    for (const provider of options.providers) {
      // Runtime guard behind the type-level guarantee: zero-cost is not optional.
      if ((provider.costTier as string) !== 'free') {
        throw new Error(`Provider ${provider.id} is not free and cannot be registered`);
      }
    }
    this.providers = new Map(options.providers.map((provider) => [provider.id, provider]));
  }

  private get mockOnly(): AIProvider | undefined {
    const mock = this.providers.get('mock');
    return mock && this.options.order.includes('mock') ? mock : undefined;
  }

  /** Approved candidates for a request, in preference order. */
  plan(request: ChatRequest, preference?: ModelPreference): RoutedCandidate[] {
    return routeCandidates(this.options.models ?? [], this.providers, this.options.order, {
      purpose: request.purpose,
      dataClassification: request.dataClassification,
      responseFormat: request.responseFormat,
      language: request.language,
      messages: request.messages,
      maxOutputTokens: this.bounded(request.maxOutputTokens),
      preference,
    });
  }

  private bounded(maxOutputTokens: number): number {
    return Math.min(maxOutputTokens, this.options.maxOutputTokensCeiling ?? 1400);
  }

  async generate(request: ChatRequest, options: GenerateOptions = {}): Promise<ChatResult> {
    const mock = this.mockOnly;
    if (mock) return this.generateWithMock(mock, request, options);

    const coordinator = this.options.coordinator;
    if (!coordinator) {
      throw new GatewayUnavailableError(
        'No capacity coordinator is configured',
        [],
        'no_coordinator',
      );
    }
    const only = options.onlyModels ? new Set(options.onlyModels) : null;
    const candidates = this.plan(request, options.preference).filter(
      (c) => !only || only.has(c.modelKey),
    );
    if (candidates.length === 0) {
      throw new GatewayUnavailableError('No approved model can serve this request', [], 'no_model');
    }

    const maxAttempts = this.options.maxAttempts ?? 2;
    const attempts: AttemptRecord[] = [];
    const exclude: string[] = [];
    let lastRetryAfter: number | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (options.signal?.aborted) {
        throw new GatewayUnavailableError('The request was cancelled', attempts, 'all_failed');
      }
      const reservation: ReserveResult = await coordinator.reserve({
        requestKey: options.requestKey,
        priority: options.priority ?? 'dialogue',
        sessionKey: options.sessionKey ?? 'anonymous',
        affinityKey: request.affinityKey,
        budgetKeys: options.budgetKeys ?? [],
        candidates: candidates.map(({ modelKey, group, rank, inputTokens, outputTokens }) => ({
          modelKey,
          group,
          rank,
          inputTokens,
          outputTokens,
        })),
        waitMs: attempt === 1 ? (options.waitMs ?? this.options.queueWaitMs ?? 0) : 0,
        exclude,
      });
      if (reservation.kind === 'cached') {
        const stored = reservation.result as StoredResult;
        return { ...stored, attempts: 0 };
      }
      if (reservation.kind === 'denied') {
        throw new GatewayUnavailableError(
          'No verified free capacity is available',
          attempts,
          attempts.length > 0 && reservation.reason === 'no_candidates'
            ? 'all_failed'
            : reservation.reason,
          reservation.retryAfterMs ?? lastRetryAfter,
        );
      }

      const chosen = candidates.find((c) => c.modelKey === reservation.modelKey);
      const provider = chosen ? this.providers.get(chosen.profile.provider) : undefined;
      if (!chosen || !provider) {
        await coordinator.commit({
          reservationId: reservation.reservationId,
          outcome: 'failure',
          failure: 'bad_request',
          latencyMs: 0,
        });
        throw new GatewayUnavailableError(
          'The reserved model is not available',
          attempts,
          'no_model',
        );
      }

      const started = Date.now();
      try {
        const output = await this.callWithTimeout(
          provider,
          {
            ...request,
            model: chosen.profile.model,
            reasoning: chosen.profile.reasoning,
            maxOutputTokens: chosen.maxOutputTokens,
          },
          options.signal,
        );
        if (options.accept && !options.accept(output.text)) {
          throw new ProviderError(
            'invalid_response',
            'Output failed validation',
            undefined,
            'model',
            output.observed,
          );
        }
        const result: StoredResult = {
          text: output.text,
          model: output.model,
          provider: provider.id,
          simulated: output.simulated,
          ...(output.usage ? { usage: output.usage } : {}),
        };
        await coordinator.commit({
          reservationId: reservation.reservationId,
          outcome: 'success',
          usage: output.usage,
          observed: output.observed,
          latencyMs: Date.now() - started,
          result,
        });
        return {
          ...output,
          provider: provider.id,
          attempts: attempts.length + 1,
          failover: reservation.failover,
        };
      } catch (error) {
        const failure =
          error instanceof ProviderError
            ? error
            : new ProviderError('unavailable', 'Provider call failed');
        attempts.push({ provider: provider.id, failure: failure.kind });
        lastRetryAfter = failure.retryAfterMs ?? lastRetryAfter;
        await coordinator.commit({
          reservationId: reservation.reservationId,
          outcome: 'failure',
          failure: failure.kind,
          scope: failure.scope,
          retryAfterMs: failure.retryAfterMs,
          observed: failure.observed,
          latencyMs: Date.now() - started,
        });
        console.warn(
          JSON.stringify({
            event: 'ai_attempt_failed',
            provider: provider.id,
            failure: failure.kind,
            attempt,
          }),
        );
        if (FINAL.has(failure.kind)) break;
        exclude.push(chosen.modelKey);
        if (attempt < maxAttempts && BACK_OFF.has(failure.kind)) {
          await sleep(backoffMs(attempt, {}, this.options.random), options.signal).catch(
            () => undefined,
          );
        }
      }
    }
    throw new GatewayUnavailableError(
      'All eligible models failed',
      attempts,
      'all_failed',
      lastRetryAfter,
    );
  }

  /** Demo mode: the deterministic mock, no quotas, labelled simulated. */
  private async generateWithMock(
    mock: AIProvider,
    request: ChatRequest,
    options: GenerateOptions,
  ): Promise<ChatResult> {
    try {
      const output = await this.callWithTimeout(
        mock,
        {
          ...request,
          model: MOCK_PROFILE.model,
          maxOutputTokens: this.bounded(request.maxOutputTokens),
        },
        options.signal,
      );
      if (options.accept && !options.accept(output.text)) {
        throw new ProviderError('invalid_response', 'Output failed validation');
      }
      return { ...output, provider: mock.id, attempts: 1 };
    } catch (error) {
      const failure = error instanceof ProviderError ? error.kind : 'unavailable';
      throw new GatewayUnavailableError('The mock provider failed', [
        { provider: mock.id, failure },
      ]);
    }
  }

  private async callWithTimeout(
    provider: AIProvider,
    request: Parameters<AIProvider['generate']>[0],
    external?: AbortSignal,
  ) {
    const controller = new AbortController();
    const onAbort = () => controller.abort(new ProviderError('cancelled', 'Request cancelled'));
    external?.addEventListener('abort', onAbort, { once: true });
    if (external?.aborted) onAbort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const reason = new ProviderError('timeout', `Provider ${provider.id} timed out`);
        controller.abort(reason);
        reject(reason);
      }, this.options.timeoutMs);
    });
    const cancelled = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        'abort',
        () => {
          const reason: unknown = controller.signal.reason;
          reject(
            reason instanceof ProviderError
              ? reason
              : new ProviderError('cancelled', 'Request cancelled'),
          );
        },
        { once: true },
      );
    });
    try {
      return await Promise.race([
        provider.generate(request, controller.signal),
        timeout,
        cancelled,
      ]);
    } finally {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    }
  }
}
