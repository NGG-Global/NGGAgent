import type { ProviderId } from '@ngg/shared';
import type { AffinityStore, QuotaGuard } from './stores';
import { ProviderError } from './types';
import type { AIProvider, ChatRequest, ChatResult, ProviderFailureKind } from './types';

export interface GatewayOptions {
  providers: readonly AIProvider[];
  /** Preferred order. Providers not listed are never used. */
  order: readonly ProviderId[];
  quota: QuotaGuard;
  affinity: AffinityStore;
  timeoutMs: number;
  /** Upper bound applied to every request, whatever the engine asks for. */
  maxOutputTokensCeiling?: number;
  now?: () => number;
}

export interface GenerateOptions {
  /** Output check. A rejected output counts as a provider failure and triggers fallback. */
  accept?: (text: string) => boolean;
}

export interface AttemptRecord {
  provider: ProviderId;
  failure: ProviderFailureKind;
}

export class GatewayUnavailableError extends Error {
  override readonly name = 'GatewayUnavailableError';

  constructor(
    message: string,
    readonly attempts: readonly AttemptRecord[],
  ) {
    super(message);
  }
}

export class AIGateway {
  private readonly providers: ReadonlyMap<ProviderId, AIProvider>;
  private readonly now: () => number;

  constructor(private readonly options: GatewayOptions) {
    for (const provider of options.providers) {
      // Runtime guard behind the type-level guarantee: zero-cost is not optional.
      if ((provider.costTier as string) !== 'free') {
        throw new Error(`Provider ${provider.id} is not free and cannot be registered`);
      }
    }
    this.providers = new Map(options.providers.map((provider) => [provider.id, provider]));
    this.now = options.now ?? Date.now;
  }

  /** Providers eligible for this request, in the order they will be tried. */
  plan(request: ChatRequest): ProviderId[] {
    const now = this.now();
    const eligible = this.options.order.filter((id) => {
      const provider = this.providers.get(id);
      return (
        provider !== undefined &&
        provider.approvedDataClasses.includes(request.dataClassification) &&
        this.options.quota.isAvailable(id, now)
      );
    });

    const pinned = request.affinityKey ? this.options.affinity.get(request.affinityKey) : undefined;
    if (pinned !== undefined && eligible.includes(pinned)) {
      return [pinned, ...eligible.filter((id) => id !== pinned)];
    }
    return eligible;
  }

  async generate(request: ChatRequest, options: GenerateOptions = {}): Promise<ChatResult> {
    const ceiling = this.options.maxOutputTokensCeiling ?? 1024;
    const bounded: ChatRequest = {
      ...request,
      maxOutputTokens: Math.min(request.maxOutputTokens, ceiling),
    };

    const candidates = this.plan(bounded);
    if (candidates.length === 0) {
      throw new GatewayUnavailableError(
        'No approved provider is currently available for this request',
        [],
      );
    }

    const attempts: AttemptRecord[] = [];
    for (const id of candidates) {
      const provider = this.providers.get(id);
      if (provider === undefined) continue;

      try {
        const output = await this.callWithTimeout(provider, bounded);
        if (options.accept && !options.accept(output.text)) {
          throw new ProviderError('invalid_response', 'Output failed validation');
        }
        if (bounded.affinityKey) this.options.affinity.set(bounded.affinityKey, id);
        return { ...output, provider: id, attempts: attempts.length + 1 };
      } catch (error) {
        const failure = error instanceof ProviderError ? error.kind : 'unavailable';
        const retryAfter = error instanceof ProviderError ? error.retryAfterMs : undefined;
        attempts.push({ provider: id, failure });
        this.options.quota.recordFailure(id, failure, this.now(), retryAfter);
      }
    }

    throw new GatewayUnavailableError('All eligible providers failed', attempts);
  }

  private async callWithTimeout(provider: AIProvider, request: ChatRequest) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ProviderError('timeout', `Provider ${provider.id} timed out`));
      }, this.options.timeoutMs);
    });
    try {
      return await Promise.race([provider.generate(request, controller.signal), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
