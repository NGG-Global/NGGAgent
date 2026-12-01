/**
 * AI capacity coordinator: the single authority for quota, concurrency, cooldowns, circuit
 * breakers, session affinity, request idempotency and evaluation jobs.
 *
 * It runs inside one Durable Object instance (see durable.ts), so every Worker isolate asks the
 * same place before calling a provider. Decisions are made synchronously on in-memory state and
 * persisted afterwards; a Durable Object processes one event at a time, so two reservations can
 * never both take the last unit of capacity. Per-isolate memory is never authoritative.
 *
 * The class is storage-agnostic and has an injectable clock, so the same logic is unit-tested
 * in Node and runs unchanged in the Durable Object.
 */

export type Priority = 'dialogue' | 'recovery' | 'evaluation' | 'admin';

/** Lower is more urgent: live dialogue, then recovery, evaluations, administrative tests. */
export const PRIORITY_RANK: Readonly<Record<Priority, number>> = {
  dialogue: 0,
  recovery: 1,
  evaluation: 2,
  admin: 3,
};

export interface Limits {
  rpm?: number | undefined;
  rpd?: number | undefined;
  tpm?: number | undefined;
  tpd?: number | undefined;
  concurrency?: number | undefined;
}

export interface CoordinatorConfig {
  /** Per model (key `provider:model`): its limits and its provider. */
  models: Readonly<Record<string, { provider: string; limits: Limits }>>;
  /** Account- or organisation-wide limits shared by all models of a provider. */
  providers: Readonly<Record<string, Limits>>;
  /** Application-enforced ceilings across all providers. */
  global: { concurrency: number; requestsPerDay: number };
  /** Application-enforced daily request budgets by budget kind (e.g. studio, workshop). */
  budgets: Readonly<Record<string, number>>;
  /**
   * Share of a model's per-minute and concurrency capacity that lower priorities may use,
   * so live dialogue keeps headroom during a workshop. 1 means no reservation.
   */
  headroom: Readonly<Record<Priority, number>>;
  queue: { maxWaiting: number; maxWaitingPerSession: number };
  circuit: { failureThreshold: number; windowMs: number; openMs: number; maxOpenMs: number };
  /** A reservation not committed within this time is treated as consumed and released. */
  leaseMs: number;
  /** Deployment-level kill switch (environment). The runtime switch is stored separately. */
  killSwitch: boolean;
  /** How long completed results stay available for duplicate requests. */
  resultTtlMs: number;
  jobTtlMs: number;
  affinityTtlMs: number;
}

export type FailureKind =
  | 'rate_limited'
  | 'quota_exhausted'
  | 'unavailable'
  | 'timeout'
  | 'invalid_response'
  | 'rejected'
  | 'auth'
  | 'bad_request'
  | 'cancelled';

export interface Candidate {
  modelKey: string;
  /** Compatibility group (privacy policy and quality tier). Failover stays inside one group. */
  group: string;
  /** Routing preference, lower first. Ties go to the model with the lower measured latency. */
  rank?: number | undefined;
  inputTokens: number;
  outputTokens: number;
}

export interface ReserveInput {
  /** Idempotency key: duplicates wait for, or reuse, the first result. */
  requestKey?: string | undefined;
  priority: Priority;
  /** Fairness unit, e.g. one participant session or one creator. */
  sessionKey: string;
  /** Pins a conversation to one model while it stays healthy. */
  affinityKey?: string | undefined;
  /** Application budgets this request counts against, e.g. `studio:<org>`. */
  budgetKeys: readonly string[];
  /**
   * Cumulative budgets that never reset (e.g. a workshop's total request budget): granted
   * requests are counted for good, and a full budget denies with `budget_exhausted`.
   */
  totalBudgets?: readonly { key: string; limit: number }[] | undefined;
  /** Ordered by preference. The first one with capacity is granted. */
  candidates: readonly Candidate[];
  /** How long to wait in the queue for capacity. 0 means answer immediately. */
  waitMs: number;
  /** Models already tried for this request (failover never returns to them). */
  exclude?: readonly string[] | undefined;
}

export type DenyReason =
  | 'kill_switch'
  | 'budget_exhausted'
  | 'capacity'
  | 'queue_full'
  | 'no_compatible_model'
  | 'no_candidates';

export type ReserveResult =
  | { kind: 'granted'; reservationId: string; modelKey: string; failover: boolean }
  | { kind: 'cached'; result: unknown }
  | { kind: 'denied'; reason: DenyReason; retryAfterMs: number };

export interface ObservedLimits {
  remainingRequests?: number | undefined;
  remainingTokens?: number | undefined;
  resetRequestsMs?: number | undefined;
  resetTokensMs?: number | undefined;
}

export interface CommitInput {
  reservationId: string;
  outcome: 'success' | 'failure';
  failure?: FailureKind | undefined;
  /** Whether the failure applies to the whole provider account (e.g. a shared free quota). */
  scope?: 'model' | 'provider' | undefined;
  retryAfterMs?: number | undefined;
  /** Actual token usage, when the provider reports it. */
  usage?: { inputTokens: number; outputTokens: number } | undefined;
  /** Remaining capacity reported by trusted provider headers. */
  observed?: ObservedLimits | undefined;
  latencyMs: number;
  /** Stored for duplicate requests with the same key (success only). */
  result?: unknown;
}

export interface CoordinatorStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list<T>(prefix: string): Promise<Map<string, T>>;
}

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface Job {
  id: string;
  purpose: string;
  status: JobStatus;
  payload: unknown;
  result?: unknown;
  error?: string | undefined;
  attempts: number;
  /** Processing attempts that ended in a provider failure (bounded by the caller). */
  failures?: number;
  leaseUntil: number;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

// ---------------------------------------------------------------------------------------------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Requests and tokens: a 60-second log plus hourly buckets for a rolling 24 hours. */
interface Window {
  minute: { at: number; id: string; tokens: number }[];
  hours: Record<number, { requests: number; tokens: number }>;
}

interface Reservation {
  id: string;
  modelKey: string;
  provider: string;
  counters: string[];
  tokens: number;
  priority: Priority;
  requestKey?: string | undefined;
  affinityKey?: string | undefined;
  group: string;
  expiresAt: number;
}

interface Circuit {
  state: 'closed' | 'open' | 'half_open';
  failures: number[];
  openUntil: number;
  openMs: number;
  probeInFlight: boolean;
}

interface Stats {
  latencyEwmaMs: number | null;
  /** The latest successful call latencies (at most LATENCY_SAMPLES), for percentiles. */
  samples?: number[] | undefined;
  hours: Record<number, { ok: number; failed: number }>;
  lastFailure?: { kind: FailureKind; at: number } | undefined;
  lastSuccessAt?: number | undefined;
}

interface PersistedState {
  windows: Record<string, Window>;
  cooldowns: Record<string, number>;
  circuits: Record<string, Circuit>;
  stats: Record<string, Stats>;
  affinity: Record<string, { modelKey: string; group: string; at: number }>;
  lastGranted: Record<string, number>;
  killSwitch: boolean;
  totals: Record<string, { count: number; updatedAt: number }>;
}

interface Waiter {
  input: ReserveInput;
  enqueuedAt: number;
  deadline: number;
  resolve: (result: ReserveResult) => void;
}

export interface ModelStatus {
  modelKey: string;
  provider: string;
  limits: Limits;
  used: { minuteRequests: number; minuteTokens: number; dayRequests: number; dayTokens: number };
  /** Configured limits minus counted use. An estimate, never provider-reported capacity. */
  estimatedRemaining: { minuteRequests: number | null; dayRequests: number | null };
  inFlight: number;
  cooldownUntil: number | null;
  circuit: Circuit['state'];
  latencyEwmaMs: number | null;
  /** Median and 95th percentile of the latest successful calls (null without samples). */
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  lastHour: { ok: number; failed: number; failureRate: number | null };
  lastFailure: { kind: FailureKind; at: number } | null;
  lastSuccessAt: number | null;
}

export interface CoordinatorStatus {
  now: number;
  killSwitch: { environment: boolean; runtime: boolean; effective: boolean };
  models: ModelStatus[];
  providers: {
    provider: string;
    limits: Limits;
    used: ModelStatus['used'];
    inFlight: number;
    cooldownUntil: number | null;
  }[];
  global: { inFlight: number; concurrency: number; dayRequests: number; requestsPerDay: number };
  budgets: { key: string; dayRequests: number; limit: number }[];
  /** Cumulative budgets (see ReserveInput.totalBudgets): requests granted so far. */
  totals: { key: string; count: number }[];
  queue: Record<Priority, number>;
}

const emptyWindow = (): Window => ({ minute: [], hours: {} });

const LATENCY_SAMPLES = 50;

/** The value at a percentile of the samples (nearest rank), or null without samples. */
export function percentile(samples: readonly number[], p: number): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1] ?? null;
}

/** A copy of a record with only the entries that pass the test (no dynamic deletes). */
function keep<V>(
  record: Record<string, V>,
  test: (key: string, value: V) => boolean,
): Record<string, V> {
  return Object.fromEntries(Object.entries(record).filter(([key, value]) => test(key, value)));
}

function prune(window: Window, now: number): void {
  window.minute = window.minute.filter((entry) => now - entry.at < MINUTE);
  const oldest = Math.floor((now - DAY) / HOUR);
  window.hours = keep(window.hours, (key) => Number(key) > oldest);
}

function usage(window: Window | undefined, now: number) {
  if (!window) return { minuteRequests: 0, minuteTokens: 0, dayRequests: 0, dayTokens: 0 };
  prune(window, now);
  const day = Object.values(window.hours).reduce(
    (sum, bucket) => ({
      requests: sum.requests + bucket.requests,
      tokens: sum.tokens + bucket.tokens,
    }),
    { requests: 0, tokens: 0 },
  );
  return {
    minuteRequests: window.minute.length,
    minuteTokens: window.minute.reduce((sum, entry) => sum + entry.tokens, 0),
    dayRequests: day.requests,
    dayTokens: day.tokens,
  };
}

/** When the oldest entry that blocks a per-minute limit leaves the window. */
function minuteRetry(window: Window, now: number): number {
  const oldest = window.minute[0];
  return oldest ? Math.max(1000, oldest.at + MINUTE - now) : 1000;
}

function dayRetry(window: Window, now: number): number {
  const hours = Object.keys(window.hours)
    .map(Number)
    .sort((a, b) => a - b);
  const first = hours[0];
  return first === undefined ? HOUR : Math.max(MINUTE, (first + 1) * HOUR + DAY - now);
}

export class CoordinatorCore {
  private state: PersistedState = {
    windows: {},
    cooldowns: {},
    circuits: {},
    stats: {},
    affinity: {},
    lastGranted: {},
    killSwitch: false,
    totals: {},
  };
  private readonly reservations = new Map<string, Reservation>();
  private readonly waiters: Waiter[] = [];
  private readonly pending = new Map<string, Promise<void>>();
  private readonly pendingResolvers = new Map<string, () => void>();
  private loaded: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private counter = 0;

  constructor(
    private config: CoordinatorConfig,
    private readonly storage: CoordinatorStorage,
    private readonly now: () => number = Date.now,
  ) {}

  /** Replaces the configuration (the Durable Object rebuilds it from its environment). */
  configure(config: CoordinatorConfig): void {
    this.config = config;
  }

  private load(): Promise<void> {
    this.loaded ??= this.storage.get<PersistedState>('state').then((stored) => {
      if (stored) this.state = { ...this.state, ...stored };
    });
    return this.loaded;
  }

  private persist(): Promise<void> {
    return this.storage.put('state', this.state);
  }

  private nextId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.now().toString(36)}-${this.counter.toString(36)}`;
  }

  private window(key: string): Window {
    return (this.state.windows[key] ??= emptyWindow());
  }

  private killed(): boolean {
    return this.config.killSwitch || this.state.killSwitch;
  }

  // -------------------------------------------------------------------------------------------
  // Reservations
  // -------------------------------------------------------------------------------------------

  async reserve(input: ReserveInput): Promise<ReserveResult> {
    await this.load();
    this.expireLeases();

    if (input.requestKey) {
      const cached = await this.storage.get<{ result: unknown; expiresAt: number }>(
        `result:${input.requestKey}`,
      );
      if (cached && cached.expiresAt > this.now()) return { kind: 'cached', result: cached.result };
      const inFlight = this.pending.get(input.requestKey);
      if (inFlight) {
        // A duplicate of a request in progress waits for it instead of calling a provider again.
        await Promise.race([inFlight, delay(input.waitMs)]);
        const after = await this.storage.get<{ result: unknown; expiresAt: number }>(
          `result:${input.requestKey}`,
        );
        if (after && after.expiresAt > this.now()) return { kind: 'cached', result: after.result };
        if (this.pending.has(input.requestKey)) {
          return { kind: 'denied', reason: 'capacity', retryAfterMs: 2000 };
        }
      }
    }

    // A twin of a request that is already waiting for capacity (a double submission) never
    // queues beside it: both would be granted when capacity frees, and the provider would be
    // called twice. The twin asks again shortly and then finds the first one's result.
    if (
      input.requestKey &&
      this.waiters.some((waiter) => waiter.input.requestKey === input.requestKey)
    ) {
      return { kind: 'denied', reason: 'capacity', retryAfterMs: 2000 };
    }

    const immediate = this.tryGrant(input);
    if (immediate.kind === 'granted') {
      await this.persist();
      return immediate;
    }
    if (immediate.kind === 'denied' && !this.queueable(immediate.reason)) return immediate;
    if (input.waitMs <= 0) return immediate;

    const sameSession = this.waiters.filter((w) => w.input.sessionKey === input.sessionKey).length;
    if (
      this.waiters.length >= this.config.queue.maxWaiting ||
      sameSession >= this.config.queue.maxWaitingPerSession
    ) {
      return {
        kind: 'denied',
        reason: 'queue_full',
        retryAfterMs: immediate.kind === 'denied' ? immediate.retryAfterMs : 2000,
      };
    }
    return new Promise<ReserveResult>((resolve) => {
      const waiter: Waiter = {
        input,
        enqueuedAt: this.now(),
        deadline: this.now() + input.waitMs,
        resolve: (result) => {
          clearTimeout(expiry);
          void this.persist().then(() => resolve(result));
        },
      };
      // The wait is bounded by a real timer, whatever the clock used for quota windows.
      const expiry = setTimeout(() => {
        if (!this.waiters.includes(waiter)) return;
        this.removeWaiter(waiter);
        waiter.resolve(this.tryGrant(input));
      }, input.waitMs);
      this.waiters.push(waiter);
      this.schedule(50);
    });
  }

  private queueable(reason: DenyReason): boolean {
    return reason === 'capacity';
  }

  /** Synchronous decision: grants the first candidate with capacity, or explains why not. */
  private tryGrant(input: ReserveInput): ReserveResult {
    const now = this.now();
    if (this.killed()) return { kind: 'denied', reason: 'kill_switch', retryAfterMs: 5 * MINUTE };
    // Never two calls for one request key at the same time.
    if (input.requestKey && this.pending.has(input.requestKey)) {
      return { kind: 'denied', reason: 'capacity', retryAfterMs: 2000 };
    }

    // Application budgets first: a spent daily budget is not something waiting can fix soon.
    const global = this.window('global');
    if (usage(global, now).dayRequests + 1 > this.config.global.requestsPerDay) {
      return { kind: 'denied', reason: 'budget_exhausted', retryAfterMs: dayRetry(global, now) };
    }
    for (const budget of input.budgetKeys) {
      const limit = this.config.budgets[budget.split(':')[0] ?? ''];
      if (limit === undefined) continue;
      const window = this.window(`budget:${budget}`);
      if (usage(window, now).dayRequests + 1 > limit) {
        return { kind: 'denied', reason: 'budget_exhausted', retryAfterMs: dayRetry(window, now) };
      }
    }
    for (const budget of input.totalBudgets ?? []) {
      // A cumulative budget does not refill: only a larger limit lets requests through again.
      if ((this.state.totals[budget.key]?.count ?? 0) + 1 > budget.limit) {
        return { kind: 'denied', reason: 'budget_exhausted', retryAfterMs: 5 * MINUTE };
      }
    }
    if (this.inFlight() >= this.config.global.concurrency) {
      return { kind: 'denied', reason: 'capacity', retryAfterMs: 1000 };
    }

    const excluded = new Set(input.exclude ?? []);
    const latency = (c: Candidate) => this.state.stats[c.modelKey]?.latencyEwmaMs ?? 0;
    let candidates = input.candidates
      .filter((c) => this.config.models[c.modelKey] !== undefined && !excluded.has(c.modelKey))
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || latency(a) - latency(b));
    const pin = input.affinityKey ? this.state.affinity[input.affinityKey] : undefined;
    if (pin && now - pin.at < this.config.affinityTtlMs) {
      // A conversation never moves to a model with a different privacy policy or quality tier.
      candidates = candidates
        .filter((c) => c.group === pin.group)
        .sort((a, b) => Number(b.modelKey === pin.modelKey) - Number(a.modelKey === pin.modelKey));
      if (candidates.length === 0) {
        return { kind: 'denied', reason: 'no_compatible_model', retryAfterMs: MINUTE };
      }
    }
    if (candidates.length === 0)
      return { kind: 'denied', reason: 'no_candidates', retryAfterMs: MINUTE };
    // A request larger than a model's whole per-minute (or daily) allowance at this priority
    // could never be granted: waiting for it would never end, so such a model is not offered.
    const fitting = candidates.filter((c) => this.canEverFit(c, input.priority));
    if (fitting.length === 0) {
      console.warn(
        JSON.stringify({
          event: 'ai_request_exceeds_limits',
          priority: input.priority,
          tokens: Math.min(...candidates.map((c) => c.inputTokens + c.outputTokens)),
        }),
      );
      return { kind: 'denied', reason: 'no_candidates', retryAfterMs: MINUTE };
    }
    candidates = fitting;

    let retryAfterMs = Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
      const blockedFor = this.blockedFor(candidate, input.priority, now);
      if (blockedFor === 0) {
        const reservation = this.grant(candidate, input, now);
        const failover = Boolean(pin && pin.modelKey !== candidate.modelKey);
        return {
          kind: 'granted',
          reservationId: reservation.id,
          modelKey: candidate.modelKey,
          failover,
        };
      }
      retryAfterMs = Math.min(retryAfterMs, blockedFor);
    }
    return {
      kind: 'denied',
      reason: 'capacity',
      retryAfterMs: Number.isFinite(retryAfterMs) ? Math.ceil(retryAfterMs) : MINUTE,
    };
  }

  /** Whether one request of this size fits the token limits at all, with nothing else running. */
  private canEverFit(candidate: Candidate, priority: Priority): boolean {
    const model = this.config.models[candidate.modelKey];
    if (!model) return false;
    const tokens = candidate.inputTokens + candidate.outputTokens;
    const share = this.config.headroom[priority];
    return [model.limits, this.config.providers[model.provider] ?? {}].every(
      (limits: Limits) =>
        (limits.tpm === undefined || tokens <= limits.tpm * share) &&
        (limits.tpd === undefined || tokens <= limits.tpd),
    );
  }

  /** 0 if the candidate can be granted now, otherwise milliseconds until it might be. */
  private blockedFor(candidate: Candidate, priority: Priority, now: number): number {
    const model = this.config.models[candidate.modelKey];
    if (!model) return Number.POSITIVE_INFINITY;
    const tokens = candidate.inputTokens + candidate.outputTokens;
    const share = this.config.headroom[priority];

    const cooldowns = [
      this.state.cooldowns[`model:${candidate.modelKey}`],
      this.state.cooldowns[`provider:${model.provider}`],
    ];
    const cooldown = Math.max(...cooldowns.map((until) => (until ?? 0) - now), 0);
    if (cooldown > 0) return cooldown;

    const circuit = this.state.circuits[candidate.modelKey];
    if (circuit?.state === 'open') {
      if (circuit.openUntil > now) return circuit.openUntil - now;
      circuit.state = 'half_open';
      circuit.probeInFlight = false;
    }
    if (circuit?.state === 'half_open' && circuit.probeInFlight) return 2000;

    const checks: [string, Limits, number][] = [
      [`model:${candidate.modelKey}`, model.limits, share],
      [`provider:${model.provider}`, this.config.providers[model.provider] ?? {}, share],
    ];
    let wait = 0;
    for (const [key, limits, fraction] of checks) {
      const window = this.window(key);
      const used = usage(window, now);
      const cap = (limit: number | undefined) =>
        limit === undefined ? Number.POSITIVE_INFINITY : Math.max(1, Math.floor(limit * fraction));
      if (this.inFlight(key) + 1 > cap(limits.concurrency)) wait = Math.max(wait, 1000);
      if (used.minuteRequests + 1 > cap(limits.rpm))
        wait = Math.max(wait, minuteRetry(window, now));
      if (limits.tpm !== undefined && used.minuteTokens + tokens > limits.tpm * fraction) {
        wait = Math.max(wait, minuteRetry(window, now));
      }
      if (limits.rpd !== undefined && used.dayRequests + 1 > limits.rpd) {
        wait = Math.max(wait, dayRetry(window, now));
      }
      if (limits.tpd !== undefined && used.dayTokens + tokens > limits.tpd) {
        wait = Math.max(wait, dayRetry(window, now));
      }
    }
    return wait;
  }

  private inFlight(counter?: string): number {
    let count = 0;
    for (const reservation of this.reservations.values()) {
      if (counter === undefined || reservation.counters.includes(counter)) count += 1;
    }
    return count;
  }

  private grant(candidate: Candidate, input: ReserveInput, now: number): Reservation {
    const model = this.config.models[candidate.modelKey];
    const provider = model?.provider ?? 'unknown';
    const tokens = candidate.inputTokens + candidate.outputTokens;
    const counters = [
      `model:${candidate.modelKey}`,
      `provider:${provider}`,
      'global',
      ...input.budgetKeys.map((key) => `budget:${key}`),
    ];
    const reservation: Reservation = {
      id: this.nextId('r'),
      modelKey: candidate.modelKey,
      provider,
      counters,
      tokens,
      priority: input.priority,
      requestKey: input.requestKey,
      affinityKey: input.affinityKey,
      group: candidate.group,
      expiresAt: now + this.config.leaseMs,
    };
    for (const budget of input.totalBudgets ?? []) {
      const total = (this.state.totals[budget.key] ??= { count: 0, updatedAt: now });
      total.count += 1;
      total.updatedAt = now;
    }
    // Cumulative budgets untouched for a week (workshops long finished) are forgotten.
    this.state.totals = keep(this.state.totals, (_key, total) => now - total.updatedAt <= 7 * DAY);
    for (const key of counters) {
      const window = this.window(key);
      window.minute.push({ at: now, id: reservation.id, tokens });
      const hour = Math.floor(now / HOUR);
      const bucket = (window.hours[hour] ??= { requests: 0, tokens: 0 });
      bucket.requests += 1;
      bucket.tokens += tokens;
    }
    const circuit = this.state.circuits[candidate.modelKey];
    if (circuit?.state === 'half_open') circuit.probeInFlight = true;
    this.reservations.set(reservation.id, reservation);
    this.state.lastGranted[input.sessionKey] = now;
    if (input.requestKey && !this.pending.has(input.requestKey)) {
      this.pending.set(
        input.requestKey,
        new Promise<void>((resolve) => this.pendingResolvers.set(input.requestKey ?? '', resolve)),
      );
    }
    return reservation;
  }

  /** Adjusts counted tokens to the provider's actual usage (or removes them if nothing ran). */
  private reconcileTokens(reservation: Reservation, actual: number): void {
    const delta = actual - reservation.tokens;
    if (delta === 0) return;
    for (const key of reservation.counters) {
      const window = this.state.windows[key];
      if (!window) continue;
      const entry = window.minute.find((item) => item.id === reservation.id);
      if (entry) entry.tokens = Math.max(0, entry.tokens + delta);
      const hour = Math.floor((reservation.expiresAt - this.config.leaseMs) / HOUR);
      const bucket = window.hours[hour];
      if (bucket) bucket.tokens = Math.max(0, bucket.tokens + delta);
    }
  }

  async commit(input: CommitInput): Promise<void> {
    await this.load();
    const reservation = this.reservations.get(input.reservationId);
    if (!reservation) return; // already expired or committed: idempotent
    this.reservations.delete(input.reservationId);
    const now = this.now();
    const stats = (this.state.stats[reservation.modelKey] ??= { latencyEwmaMs: null, hours: {} });
    const hour = Math.floor(now / HOUR);
    const bucket = (stats.hours[hour] ??= { ok: 0, failed: 0 });
    stats.hours = keep(stats.hours, (key) => Number(key) >= hour - 24);

    if (input.usage) {
      this.reconcileTokens(reservation, input.usage.inputTokens + input.usage.outputTokens);
    } else if (
      input.outcome === 'failure' &&
      (input.failure === 'rate_limited' ||
        input.failure === 'quota_exhausted' ||
        input.failure === 'auth' ||
        input.failure === 'bad_request')
    ) {
      // Refused before generation: no tokens were consumed.
      this.reconcileTokens(reservation, 0);
    }

    if (input.observed) this.applyObserved(reservation, input.observed, now);

    if (input.outcome === 'success') {
      bucket.ok += 1;
      stats.latencyEwmaMs =
        stats.latencyEwmaMs === null
          ? input.latencyMs
          : Math.round(stats.latencyEwmaMs * 0.8 + input.latencyMs * 0.2);
      stats.samples = [...(stats.samples ?? []), input.latencyMs].slice(-LATENCY_SAMPLES);
      stats.lastSuccessAt = now;
      const circuit = this.state.circuits[reservation.modelKey];
      if (circuit) {
        circuit.state = 'closed';
        circuit.failures = [];
        circuit.probeInFlight = false;
        circuit.openMs = this.config.circuit.openMs;
      }
      if (reservation.affinityKey && !this.state.affinity[reservation.affinityKey]) {
        this.state.affinity[reservation.affinityKey] = {
          modelKey: reservation.modelKey,
          group: reservation.group,
          at: now,
        };
      } else if (reservation.affinityKey) {
        const pin = this.state.affinity[reservation.affinityKey];
        if (pin) pin.at = now;
      }
      if (reservation.requestKey && input.result !== undefined) {
        await this.storage.put(`result:${reservation.requestKey}`, {
          result: input.result,
          expiresAt: now + this.config.resultTtlMs,
        });
      }
    } else {
      bucket.failed += 1;
      stats.lastFailure = { kind: input.failure ?? 'unavailable', at: now };
      this.applyFailure(reservation, input, now);
    }

    this.finishPending(reservation.requestKey);
    this.pruneAffinity(now);
    await this.persist();
    this.drain();
  }

  private finishPending(requestKey: string | undefined): void {
    if (!requestKey) return;
    this.pendingResolvers.get(requestKey)?.();
    this.pendingResolvers.delete(requestKey);
    this.pending.delete(requestKey);
  }

  private applyObserved(reservation: Reservation, observed: ObservedLimits, now: number): void {
    // Trusted headers can only make us more careful: an exhausted window becomes a cooldown.
    const scopeKey = `model:${reservation.modelKey}`;
    if (observed.remainingRequests === 0 && observed.resetRequestsMs !== undefined) {
      this.cooldown(scopeKey, now + observed.resetRequestsMs);
    }
    if (
      observed.remainingTokens !== undefined &&
      observed.remainingTokens <= 0 &&
      observed.resetTokensMs !== undefined
    ) {
      this.cooldown(scopeKey, now + observed.resetTokensMs);
    }
  }

  private cooldown(key: string, until: number): void {
    this.state.cooldowns[key] = Math.max(this.state.cooldowns[key] ?? 0, until);
  }

  private applyFailure(reservation: Reservation, input: CommitInput, now: number): void {
    const target =
      input.scope === 'provider'
        ? `provider:${reservation.provider}`
        : `model:${reservation.modelKey}`;
    switch (input.failure) {
      case 'rate_limited':
        this.cooldown(target, now + (input.retryAfterMs ?? MINUTE));
        return;
      case 'quota_exhausted':
        this.cooldown(target, now + (input.retryAfterMs ?? HOUR));
        return;
      case 'auth':
        // A rejected credential will not fix itself: stop calling until an administrator acts.
        this.cooldown(`provider:${reservation.provider}`, now + HOUR);
        return;
      case 'cancelled':
      case 'bad_request':
        return;
      default: {
        if (input.retryAfterMs !== undefined) this.cooldown(target, now + input.retryAfterMs);
        const circuit = (this.state.circuits[reservation.modelKey] ??= {
          state: 'closed',
          failures: [],
          openUntil: 0,
          openMs: this.config.circuit.openMs,
          probeInFlight: false,
        });
        circuit.failures = [
          ...circuit.failures.filter((at) => now - at < this.config.circuit.windowMs),
          now,
        ];
        if (circuit.state === 'half_open') {
          circuit.openMs = Math.min(circuit.openMs * 2, this.config.circuit.maxOpenMs);
          circuit.state = 'open';
          circuit.openUntil = now + circuit.openMs;
          circuit.probeInFlight = false;
        } else if (circuit.failures.length >= this.config.circuit.failureThreshold) {
          circuit.state = 'open';
          circuit.openUntil = now + circuit.openMs;
        }
      }
    }
  }

  private expireLeases(): void {
    const now = this.now();
    for (const reservation of [...this.reservations.values()]) {
      if (reservation.expiresAt <= now) {
        this.reservations.delete(reservation.id);
        this.finishPending(reservation.requestKey);
      }
    }
  }

  private pruneAffinity(now: number): void {
    this.state.affinity = keep(
      this.state.affinity,
      (_key, pin) => now - pin.at <= this.config.affinityTtlMs,
    );
    this.state.lastGranted = keep(this.state.lastGranted, (_key, at) => now - at <= HOUR);
    this.state.cooldowns = keep(this.state.cooldowns, (_key, until) => until > now);
  }

  // -------------------------------------------------------------------------------------------
  // Fair queue
  // -------------------------------------------------------------------------------------------

  private schedule(ms: number): void {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.drain();
    }, ms);
  }

  /**
   * Grants waiting requests: most urgent priority first; within a priority, the session that was
   * served longest ago first (round robin across participants); then arrival order.
   */
  drain(): void {
    this.expireLeases();
    const now = this.now();
    const ordered = [...this.waiters].sort(
      (a, b) =>
        PRIORITY_RANK[a.input.priority] - PRIORITY_RANK[b.input.priority] ||
        (this.state.lastGranted[a.input.sessionKey] ?? 0) -
          (this.state.lastGranted[b.input.sessionKey] ?? 0) ||
        a.enqueuedAt - b.enqueuedAt,
    );
    for (const waiter of ordered) {
      const result = this.tryGrant(waiter.input);
      if (
        result.kind === 'granted' ||
        (result.kind === 'denied' && !this.queueable(result.reason))
      ) {
        this.removeWaiter(waiter);
        waiter.resolve(result);
      } else if (waiter.deadline <= now) {
        this.removeWaiter(waiter);
        waiter.resolve(result);
      }
    }
    if (this.waiters.length > 0) this.schedule(250);
  }

  private removeWaiter(waiter: Waiter): void {
    const index = this.waiters.indexOf(waiter);
    if (index >= 0) this.waiters.splice(index, 1);
  }

  // -------------------------------------------------------------------------------------------
  // Administration and status
  // -------------------------------------------------------------------------------------------

  async setKillSwitch(enabled: boolean): Promise<void> {
    await this.load();
    this.state.killSwitch = enabled;
    await this.persist();
    if (enabled) this.drain();
  }

  async resetCooldowns(provider: string): Promise<void> {
    await this.load();
    this.state.cooldowns = keep(
      this.state.cooldowns,
      (key) => key !== `provider:${provider}` && !key.startsWith(`model:${provider}:`),
    );
    for (const [modelKey, circuit] of Object.entries(this.state.circuits)) {
      if (modelKey.startsWith(`${provider}:`)) {
        circuit.state = 'closed';
        circuit.failures = [];
        circuit.probeInFlight = false;
      }
    }
    await this.persist();
  }

  async status(): Promise<CoordinatorStatus> {
    await this.load();
    this.expireLeases();
    const now = this.now();
    const remaining = (limit: number | undefined, used: number) =>
      limit === undefined ? null : Math.max(0, limit - used);
    const models: ModelStatus[] = Object.entries(this.config.models).map(([modelKey, model]) => {
      const used = usage(this.state.windows[`model:${modelKey}`], now);
      const stats = this.state.stats[modelKey];
      const hours = Object.entries(stats?.hours ?? {}).filter(
        ([hour]) => Number(hour) >= Math.floor(now / HOUR) - 1,
      );
      const ok = hours.reduce((sum, [, b]) => sum + b.ok, 0);
      const failed = hours.reduce((sum, [, b]) => sum + b.failed, 0);
      const until = Math.max(
        this.state.cooldowns[`model:${modelKey}`] ?? 0,
        this.state.cooldowns[`provider:${model.provider}`] ?? 0,
      );
      const circuit = this.state.circuits[modelKey];
      return {
        modelKey,
        provider: model.provider,
        limits: model.limits,
        used,
        estimatedRemaining: {
          minuteRequests: remaining(model.limits.rpm, used.minuteRequests),
          dayRequests: remaining(model.limits.rpd, used.dayRequests),
        },
        inFlight: this.inFlight(`model:${modelKey}`),
        cooldownUntil: until > now ? until : null,
        circuit:
          circuit?.state === 'open' && circuit.openUntil <= now
            ? 'half_open'
            : (circuit?.state ?? 'closed'),
        latencyEwmaMs: stats?.latencyEwmaMs ?? null,
        latencyP50Ms: percentile(stats?.samples ?? [], 50),
        latencyP95Ms: percentile(stats?.samples ?? [], 95),
        lastHour: { ok, failed, failureRate: ok + failed === 0 ? null : failed / (ok + failed) },
        lastFailure: stats?.lastFailure ?? null,
        lastSuccessAt: stats?.lastSuccessAt ?? null,
      };
    });
    const providerIds = [...new Set(Object.values(this.config.models).map((m) => m.provider))];
    const queue: Record<Priority, number> = { dialogue: 0, recovery: 0, evaluation: 0, admin: 0 };
    for (const waiter of this.waiters) queue[waiter.input.priority] += 1;
    const globalUsed = usage(this.state.windows.global, now);
    return {
      now,
      killSwitch: {
        environment: this.config.killSwitch,
        runtime: this.state.killSwitch,
        effective: this.killed(),
      },
      models,
      providers: providerIds.map((provider) => {
        const until = this.state.cooldowns[`provider:${provider}`] ?? 0;
        return {
          provider,
          limits: this.config.providers[provider] ?? {},
          used: usage(this.state.windows[`provider:${provider}`], now),
          inFlight: this.inFlight(`provider:${provider}`),
          cooldownUntil: until > now ? until : null,
        };
      }),
      global: {
        inFlight: this.inFlight(),
        concurrency: this.config.global.concurrency,
        dayRequests: globalUsed.dayRequests,
        requestsPerDay: this.config.global.requestsPerDay,
      },
      budgets: Object.keys(this.state.windows)
        .filter((key) => key.startsWith('budget:'))
        .map((key) => {
          const budget = key.slice('budget:'.length);
          return {
            key: budget,
            dayRequests: usage(this.state.windows[key], now).dayRequests,
            limit: this.config.budgets[budget.split(':')[0] ?? ''] ?? 0,
          };
        }),
      totals: Object.entries(this.state.totals).map(([key, total]) => ({
        key,
        count: total.count,
      })),
      queue,
    };
  }

  // -------------------------------------------------------------------------------------------
  // Jobs: persisted state for client-driven, resumable processing (evaluations)
  // -------------------------------------------------------------------------------------------

  async jobSubmit(id: string, purpose: string, payload: unknown): Promise<Job> {
    await this.load();
    const existing = await this.jobGet(id);
    if (existing) return existing;
    const now = this.now();
    const job: Job = {
      id,
      purpose,
      status: 'queued',
      payload,
      attempts: 0,
      leaseUntil: 0,
      createdAt: now,
      updatedAt: now,
      expiresAt: now + this.config.jobTtlMs,
    };
    await this.storage.put(`job:${id}`, job);
    return job;
  }

  async jobGet(id: string): Promise<Job | undefined> {
    const job = await this.storage.get<Job>(`job:${id}`);
    if (!job) return undefined;
    if (job.expiresAt <= this.now()) {
      await this.storage.delete(`job:${id}`);
      return undefined;
    }
    return job;
  }

  /** Takes a lease on a queued job (or one whose processor stopped responding). */
  async jobClaim(id: string, leaseMs: number): Promise<{ claimed: boolean; job: Job | undefined }> {
    const job = await this.jobGet(id);
    if (!job) return { claimed: false, job: undefined };
    const now = this.now();
    const claimable =
      job.status === 'queued' || (job.status === 'running' && job.leaseUntil <= now);
    if (!claimable) return { claimed: false, job };
    const next: Job = {
      ...job,
      status: 'running',
      attempts: job.attempts + 1,
      leaseUntil: now + leaseMs,
      updatedAt: now,
    };
    await this.storage.put(`job:${id}`, next);
    return { claimed: true, job: next };
  }

  /**
   * Returns a running job to the queue: no capacity was free (not counted), or the attempt
   * failed and may be tried again (counted in `failures`, so the caller can bound retries).
   */
  async jobRelease(id: string, options: { failed?: boolean } = {}): Promise<void> {
    const job = await this.jobGet(id);
    if (!job || job.status !== 'running') return;
    await this.storage.put(`job:${id}`, {
      ...job,
      status: 'queued',
      failures: (job.failures ?? 0) + (options.failed ? 1 : 0),
      leaseUntil: 0,
      updatedAt: this.now(),
    });
  }

  /**
   * Puts a failed job back in the queue when a person asks to try again, at most once per
   * `minAgeMs`. A job that is done, queued or running is returned unchanged, so a retry can
   * never produce a second result.
   */
  async jobRetry(id: string, minAgeMs: number): Promise<Job | undefined> {
    const job = await this.jobGet(id);
    if (!job || job.status !== 'failed') return job;
    const now = this.now();
    if (now - job.updatedAt < minAgeMs) return job;
    const next: Job = {
      ...job,
      status: 'queued',
      error: undefined,
      failures: 0,
      leaseUntil: 0,
      updatedAt: now,
    };
    await this.storage.put(`job:${id}`, next);
    return next;
  }

  async jobFinish(id: string, outcome: { result: unknown } | { error: string }): Promise<void> {
    const job = await this.jobGet(id);
    if (!job) return;
    const next: Job =
      'result' in outcome
        ? { ...job, status: 'done', result: outcome.result, leaseUntil: 0, updatedAt: this.now() }
        : { ...job, status: 'failed', error: outcome.error, leaseUntil: 0, updatedAt: this.now() };
    await this.storage.put(`job:${id}`, next);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

/** In-memory storage for tests and local development without a Durable Object. */
export class MemoryCoordinatorStorage implements CoordinatorStorage {
  private readonly data = new Map<string, string>();

  async get<T>(key: string): Promise<T | undefined> {
    const raw = this.data.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as T);
  }

  async put(key: string, value: unknown): Promise<void> {
    this.data.set(key, JSON.stringify(value));
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }

  async list<T>(prefix: string): Promise<Map<string, T>> {
    const result = new Map<string, T>();
    for (const [key, raw] of this.data) {
      if (key.startsWith(prefix)) result.set(key, JSON.parse(raw) as T);
    }
    return result;
  }
}
