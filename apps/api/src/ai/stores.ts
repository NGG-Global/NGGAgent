import type { ProviderId } from '@ngg/shared';
import type { ProviderFailureKind } from './types';

/**
 * Tracks provider cooldowns after rate-limit and quota failures so the gateway stops
 * calling a provider that has said "no" until its window resets. Never retries around a quota.
 */
export interface QuotaGuard {
  isAvailable(provider: ProviderId, now: number): boolean;
  recordFailure(
    provider: ProviderId,
    kind: ProviderFailureKind,
    now: number,
    retryAfterMs?: number,
  ): void;
}

export interface AffinityStore {
  get(key: string): ProviderId | undefined;
  set(key: string, provider: ProviderId): void;
}

const DEFAULT_COOLDOWN_MS: Partial<Record<ProviderFailureKind, number>> = {
  rate_limited: 60_000,
  quota_exhausted: 60 * 60_000,
  unavailable: 30_000,
  timeout: 15_000,
};

/**
 * Per-isolate implementation. Cloudflare may run many isolates, so this is best-effort only;
 * a Durable Object implementation replaces it when real providers are enabled (see ARCHITECTURE.md).
 */
export class InMemoryQuotaGuard implements QuotaGuard {
  private readonly blockedUntil = new Map<ProviderId, number>();

  isAvailable(provider: ProviderId, now: number): boolean {
    const until = this.blockedUntil.get(provider);
    return until === undefined || until <= now;
  }

  recordFailure(
    provider: ProviderId,
    kind: ProviderFailureKind,
    now: number,
    retryAfterMs?: number,
  ): void {
    const cooldown = retryAfterMs ?? DEFAULT_COOLDOWN_MS[kind];
    if (cooldown === undefined) return;
    const until = now + cooldown;
    this.blockedUntil.set(provider, Math.max(until, this.blockedUntil.get(provider) ?? 0));
  }
}

/** Bounded map with least-recently-set eviction. */
export class InMemoryAffinityStore implements AffinityStore {
  private readonly entries = new Map<string, ProviderId>();

  constructor(private readonly maxEntries = 1000) {}

  get(key: string): ProviderId | undefined {
    return this.entries.get(key);
  }

  set(key: string, provider: ProviderId): void {
    this.entries.delete(key);
    this.entries.set(key, provider);
    if (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }
}
