import { DurableObject } from 'cloudflare:workers';
import type { Bindings } from '../../config';
import { coordinatorConfig, parseAiSettings } from '../settings';
import { CoordinatorCore } from './core';
import type { CommitInput, CoordinatorStorage, ReserveInput } from './core';

class DurableStorage implements CoordinatorStorage {
  constructor(private readonly storage: DurableObjectStorage) {}

  get<T>(key: string): Promise<T | undefined> {
    return this.storage.get<T>(key);
  }

  put(key: string, value: unknown): Promise<void> {
    return this.storage.put(key, value);
  }

  async delete(key: string): Promise<void> {
    await this.storage.delete(key);
  }

  list<T>(prefix: string): Promise<Map<string, T>> {
    return this.storage.list<T>({ prefix });
  }
}

/**
 * The single AI capacity coordinator (one instance, named "global"), SQLite-backed so it runs
 * on the Workers Free plan. It never calls a provider itself: Workers reserve here, call the
 * provider, and report back. Its configuration comes from the same environment variables as the
 * Workers, so both always agree on the approved models and limits.
 */
export class AiCoordinator extends DurableObject<Bindings> {
  private readonly core: CoordinatorCore;

  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    this.core = new CoordinatorCore(
      coordinatorConfig(parseAiSettings(env as Record<string, unknown>)),
      new DurableStorage(ctx.storage),
    );
  }

  reserve(input: ReserveInput) {
    return this.core.reserve(input);
  }

  commit(input: CommitInput) {
    return this.core.commit(input);
  }

  status() {
    return this.core.status();
  }

  setKillSwitch(enabled: boolean) {
    return this.core.setKillSwitch(enabled);
  }

  resetCooldowns(provider: string) {
    return this.core.resetCooldowns(provider);
  }

  jobSubmit(id: string, purpose: string, payload: unknown) {
    return this.core.jobSubmit(id, purpose, payload);
  }

  jobGet(id: string) {
    return this.core.jobGet(id);
  }

  jobClaim(id: string, leaseMs: number) {
    return this.core.jobClaim(id, leaseMs);
  }

  jobRelease(id: string, options?: { failed?: boolean }) {
    return this.core.jobRelease(id, options);
  }

  jobRetry(id: string, minAgeMs: number) {
    return this.core.jobRetry(id, minAgeMs);
  }

  jobFinish(id: string, outcome: { result: unknown } | { error: string }) {
    return this.core.jobFinish(id, outcome);
  }
}
