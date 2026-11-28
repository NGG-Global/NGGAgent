import { describe, expect, it } from 'vitest';
import { CoordinatorCore, MemoryCoordinatorStorage, percentile } from '../src/ai/coordinator/core';
import type {
  Candidate,
  CoordinatorConfig,
  Priority,
  ReserveInput,
  ReserveResult,
} from '../src/ai/coordinator/core';

const MINUTE = 60_000;

function config(overrides: Partial<CoordinatorConfig> = {}): CoordinatorConfig {
  return {
    models: {
      'groq:a': { provider: 'groq', limits: { rpm: 10, rpd: 100, tpm: 10_000, concurrency: 5 } },
      'groq:b': { provider: 'groq', limits: { rpm: 10, rpd: 100, concurrency: 5 } },
      'gemini:c': { provider: 'gemini', limits: { rpm: 10, rpd: 100, concurrency: 5 } },
    },
    providers: {},
    global: { concurrency: 50, requestsPerDay: 1000 },
    budgets: { studio: 500, workshop: 300 },
    headroom: { dialogue: 1, recovery: 1, evaluation: 0.8, admin: 0.5 },
    queue: { maxWaiting: 20, maxWaitingPerSession: 2 },
    circuit: { failureThreshold: 3, windowMs: MINUTE, openMs: 30_000, maxOpenMs: 5 * MINUTE },
    leaseMs: 30_000,
    killSwitch: false,
    resultTtlMs: 10 * MINUTE,
    jobTtlMs: 60 * MINUTE,
    affinityTtlMs: 6 * 60 * MINUTE,
    ...overrides,
  };
}

function setup(overrides: Partial<CoordinatorConfig> = {}) {
  const clock = { now: 1_800_000_000_000 };
  const storage = new MemoryCoordinatorStorage();
  const core = new CoordinatorCore(config(overrides), storage, () => clock.now);
  return { core, clock, storage };
}

const candidate = (modelKey: string, group = 'g1', tokens = 100): Candidate => ({
  modelKey,
  group,
  inputTokens: tokens,
  outputTokens: tokens,
});

const request = (overrides: Partial<ReserveInput> = {}): ReserveInput => ({
  priority: 'dialogue',
  sessionKey: 's1',
  budgetKeys: [],
  candidates: [candidate('groq:a')],
  waitMs: 0,
  ...overrides,
});

const granted = (result: ReserveResult) => {
  if (result.kind !== 'granted') throw new Error(`expected granted, got ${JSON.stringify(result)}`);
  return result;
};

describe('coordinator: atomic quota reservations', () => {
  it('never grants more than the per-minute limit, even to 100 simultaneous requests', async () => {
    const { core } = setup();
    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) => core.reserve(request({ sessionKey: `s${i}` }))),
    );
    expect(results.filter((r) => r.kind === 'granted')).toHaveLength(5); // concurrency 5 binds first
    const denied = results.filter((r) => r.kind === 'denied');
    expect(denied.every((r) => r.kind === 'denied' && r.reason === 'capacity')).toBe(true);
  });

  it('declines at once a request larger than the per-minute allowance at its priority', async () => {
    const { core } = setup();
    // groq:a allows 10,000 tokens a minute; evaluations may use 80% of it.
    const large = candidate('groq:a', 'g1', 4_500); // 9,000 tokens in all
    const evaluation = await core.reserve(
      request({ priority: 'evaluation', candidates: [large], waitMs: 5_000 }),
    );
    expect(evaluation).toMatchObject({ kind: 'denied', reason: 'no_candidates' });
    // The same request at dialogue priority fits the full allowance.
    granted(await core.reserve(request({ candidates: [large] })));
  });

  it('counts requests in a rolling minute and tells callers when to retry', async () => {
    const { core, clock } = setup();
    for (let i = 0; i < 10; i += 1) {
      const r = granted(await core.reserve(request({ sessionKey: `s${i}` })));
      await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 100 });
    }
    const blocked = await core.reserve(request());
    expect(blocked).toMatchObject({ kind: 'denied', reason: 'capacity' });
    expect(blocked.kind === 'denied' && blocked.retryAfterMs).toBeGreaterThan(50_000);
    clock.now += MINUTE + 1;
    expect((await core.reserve(request())).kind).toBe('granted');
  });

  it('reconciles estimated tokens with reported usage', async () => {
    const { core } = setup();
    // 4,000 estimated tokens each: the third would exceed 10,000 per minute.
    const big = candidate('groq:a', 'g1', 2000);
    const first = granted(await core.reserve(request({ candidates: [big] })));
    granted(await core.reserve(request({ candidates: [big], sessionKey: 's2' })));
    expect((await core.reserve(request({ candidates: [big], sessionKey: 's3' }))).kind).toBe(
      'denied',
    );
    await core.commit({
      reservationId: first.reservationId,
      outcome: 'success',
      latencyMs: 50,
      usage: { inputTokens: 300, outputTokens: 200 },
    });
    expect((await core.reserve(request({ candidates: [big], sessionKey: 's3' }))).kind).toBe(
      'granted',
    );
  });

  it('enforces provider-wide limits shared by all models of an account', async () => {
    const { core } = setup({ providers: { groq: { rpm: 3 } } });
    const both = [candidate('groq:a'), candidate('groq:b')];
    for (let i = 0; i < 3; i += 1)
      granted(await core.reserve(request({ candidates: both, sessionKey: `s${i}` })));
    const fourth = await core.reserve(request({ candidates: both, sessionKey: 's9' }));
    expect(fourth).toMatchObject({ kind: 'denied', reason: 'capacity' });
  });

  it('keeps state across a restart (persisted, not per-instance memory)', async () => {
    const { core, storage, clock } = setup();
    for (let i = 0; i < 10; i += 1) {
      const r = granted(await core.reserve(request({ sessionKey: `s${i}` })));
      await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 10 });
    }
    const restarted = new CoordinatorCore(config(), storage, () => clock.now);
    expect((await restarted.reserve(request())).kind).toBe('denied');
  });

  it('releases a reservation whose holder never commits once its lease expires', async () => {
    const { core, clock } = setup({
      models: { 'groq:a': { provider: 'groq', limits: { concurrency: 1 } } },
    });
    granted(await core.reserve(request()));
    expect((await core.reserve(request({ sessionKey: 's2' }))).kind).toBe('denied');
    clock.now += 30_001;
    expect((await core.reserve(request({ sessionKey: 's2' }))).kind).toBe('granted');
  });
});

describe('coordinator: provider failures', () => {
  it('honours Retry-After on HTTP 429 and fails over to the next candidate meanwhile', async () => {
    const { core, clock } = setup();
    const both = [candidate('groq:a'), candidate('groq:b')];
    const first = granted(await core.reserve(request({ candidates: both })));
    expect(first.modelKey).toBe('groq:a');
    await core.commit({
      reservationId: first.reservationId,
      outcome: 'failure',
      failure: 'rate_limited',
      retryAfterMs: 20_000,
      latencyMs: 30,
    });
    expect(granted(await core.reserve(request({ candidates: both }))).modelKey).toBe('groq:b');
    clock.now += 20_001;
    expect(granted(await core.reserve(request({ candidates: both }))).modelKey).toBe('groq:a');
  });

  it('applies an account-wide cooldown when the provider says the shared quota is spent', async () => {
    const { core } = setup();
    const both = [candidate('groq:a'), candidate('groq:b')];
    const first = granted(await core.reserve(request({ candidates: both })));
    await core.commit({
      reservationId: first.reservationId,
      outcome: 'failure',
      failure: 'quota_exhausted',
      scope: 'provider',
      latencyMs: 10,
    });
    expect(await core.reserve(request({ candidates: both }))).toMatchObject({ kind: 'denied' });
  });

  it('opens a circuit after repeated failures and probes once after the open period', async () => {
    const { core, clock } = setup();
    for (let i = 0; i < 3; i += 1) {
      const r = granted(await core.reserve(request({ sessionKey: `s${i}` })));
      await core.commit({
        reservationId: r.reservationId,
        outcome: 'failure',
        failure: 'unavailable',
        latencyMs: 10,
      });
    }
    expect(await core.reserve(request())).toMatchObject({ kind: 'denied', reason: 'capacity' });
    clock.now += 30_001;
    const probe = granted(await core.reserve(request()));
    // Only one probe while half-open.
    expect((await core.reserve(request({ sessionKey: 's2' }))).kind).toBe('denied');
    await core.commit({ reservationId: probe.reservationId, outcome: 'success', latencyMs: 10 });
    expect((await core.reserve(request({ sessionKey: 's2' }))).kind).toBe('granted');
    expect((await core.status()).models.find((m) => m.modelKey === 'groq:a')?.circuit).toBe(
      'closed',
    );
  });

  it('treats trusted rate-limit headers reporting zero remaining as a cooldown', async () => {
    const { core } = setup();
    const r = granted(await core.reserve(request()));
    await core.commit({
      reservationId: r.reservationId,
      outcome: 'success',
      latencyMs: 10,
      observed: { remainingRequests: 0, resetRequestsMs: 15_000 },
    });
    expect(await core.reserve(request())).toMatchObject({ kind: 'denied', reason: 'capacity' });
  });
});

describe('coordinator: session affinity', () => {
  it('keeps a conversation on its model and never fails over to another privacy or quality group', async () => {
    const { core } = setup();
    const list = [
      candidate('groq:a', 'no-training/standard'),
      candidate('gemini:c', 'free-review/standard'),
    ];
    const first = granted(await core.reserve(request({ affinityKey: 'conv', candidates: list })));
    await core.commit({ reservationId: first.reservationId, outcome: 'success', latencyMs: 10 });
    // Reversed preference: the pin still wins.
    const again = granted(
      await core.reserve(request({ affinityKey: 'conv', candidates: [...list].reverse() })),
    );
    expect(again.modelKey).toBe('groq:a');
    await core.commit({
      reservationId: again.reservationId,
      outcome: 'failure',
      failure: 'rate_limited',
      retryAfterMs: 60_000,
      latencyMs: 10,
    });
    // The only other model is in a different group: refuse rather than switch silently.
    expect(await core.reserve(request({ affinityKey: 'conv', candidates: list }))).toMatchObject({
      kind: 'denied',
      reason: 'capacity',
    });
    const compatible = [...list, candidate('groq:b', 'no-training/standard')];
    const failover = granted(
      await core.reserve(request({ affinityKey: 'conv', candidates: compatible })),
    );
    expect(failover).toMatchObject({ modelKey: 'groq:b', failover: true });
  });

  it('refuses when no model of the pinned group remains', async () => {
    const { core } = setup();
    const r = granted(
      await core.reserve(request({ affinityKey: 'conv', candidates: [candidate('groq:a', 'A')] })),
    );
    await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 10 });
    expect(
      await core.reserve(
        request({ affinityKey: 'conv', candidates: [candidate('gemini:c', 'B')] }),
      ),
    ).toMatchObject({ kind: 'denied', reason: 'no_compatible_model' });
  });
});

describe('coordinator: scheduling', () => {
  const oneSlot = () =>
    setup({ models: { 'groq:a': { provider: 'groq', limits: { concurrency: 1, rpm: 100 } } } });

  it('serves live dialogue before evaluations and administrative tests', async () => {
    const { core } = oneSlot();
    const holder = granted(await core.reserve(request({ sessionKey: 'holder' })));
    const order: Priority[] = [];
    const wait = (priority: Priority, sessionKey: string) =>
      core.reserve(request({ priority, sessionKey, waitMs: 5000 })).then(async (r) => {
        order.push(priority);
        if (r.kind === 'granted')
          await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 1 });
      });
    const all = Promise.all([
      wait('admin', 'a'),
      wait('evaluation', 'b'),
      wait('dialogue', 'c'),
      wait('recovery', 'd'),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await core.commit({ reservationId: holder.reservationId, outcome: 'success', latencyMs: 1 });
    await all;
    expect(order).toEqual(['dialogue', 'recovery', 'evaluation', 'admin']);
  });

  it('rotates fairly between participants within the same priority', async () => {
    const { core } = oneSlot();
    const holder = granted(await core.reserve(request({ sessionKey: 'p1' })));
    const order: string[] = [];
    const wait = (sessionKey: string) =>
      core.reserve(request({ sessionKey, waitMs: 5000 })).then(async (r) => {
        order.push(sessionKey);
        if (r.kind === 'granted')
          await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 1 });
      });
    // p1 was just served; p2 and p3 have waited without service.
    const all = Promise.all([wait('p1'), wait('p2'), wait('p3')]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await core.commit({ reservationId: holder.reservationId, outcome: 'success', latencyMs: 1 });
    await all;
    expect(order[order.length - 1]).toBe('p1');
  });

  it('bounds the queue overall and per participant', async () => {
    const { core } = setup({
      models: { 'groq:a': { provider: 'groq', limits: { concurrency: 1 } } },
      queue: { maxWaiting: 3, maxWaitingPerSession: 1 },
    });
    granted(await core.reserve(request({ sessionKey: 'holder' })));
    void core.reserve(request({ sessionKey: 'x', waitMs: 2000 }));
    await Promise.resolve();
    expect(await core.reserve(request({ sessionKey: 'x', waitMs: 2000 }))).toMatchObject({
      kind: 'denied',
      reason: 'queue_full',
    });
  });

  it('keeps headroom for dialogue: administrative tests use at most half of a model', async () => {
    const { core } = setup();
    let adminGranted = 0;
    for (let i = 0; i < 10; i += 1) {
      const r = await core.reserve(request({ priority: 'admin', sessionKey: `a${i}` }));
      if (r.kind === 'granted') {
        adminGranted += 1;
        await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 1 });
      }
    }
    expect(adminGranted).toBe(5);
    expect((await core.reserve(request({ priority: 'dialogue' }))).kind).toBe('granted');
  });
});

describe('coordinator: idempotency, budgets and the kill switch', () => {
  it('answers a duplicate in progress with the first result, calling the provider once', async () => {
    const { core } = setup();
    const first = granted(await core.reserve(request({ requestKey: 'turn-1' })));
    const duplicate = core.reserve(request({ requestKey: 'turn-1', waitMs: 5000 }));
    await core.commit({
      reservationId: first.reservationId,
      outcome: 'success',
      latencyMs: 10,
      result: { reply: 'שלום' },
    });
    expect(await duplicate).toEqual({ kind: 'cached', result: { reply: 'שלום' } });
    // A later duplicate is served from the stored result too, without counting a request.
    expect(await core.reserve(request({ requestKey: 'turn-1' }))).toEqual({
      kind: 'cached',
      result: { reply: 'שלום' },
    });
    expect(
      (await core.status()).models.find((m) => m.modelKey === 'groq:a')?.used.minuteRequests,
    ).toBe(1);
  });

  it('never grants two queued twins of one request when capacity frees up', async () => {
    const { core } = setup({
      models: { 'groq:a': { provider: 'groq', limits: { rpm: 100, concurrency: 2 } } },
    });
    const busy = [
      granted(await core.reserve(request({ sessionKey: 'other-1' }))),
      granted(await core.reserve(request({ sessionKey: 'other-2' }))),
    ];
    // A double submission: both twins arrive while no capacity is free.
    const twins = [
      core.reserve(request({ requestKey: 'turn:s1:k1', waitMs: 2000 })),
      core.reserve(request({ requestKey: 'turn:s1:k1', waitMs: 2000 })),
    ];
    await new Promise((resolve) => setTimeout(resolve, 20)); // both are in the queue now
    // Two places free up at once.
    for (const r of busy) {
      await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 1 });
    }
    const results = await Promise.all(twins);
    expect(results.filter((r) => r.kind === 'granted')).toHaveLength(1);
    const found = results.find((r) => r.kind === 'granted');
    if (!found) throw new Error('one twin should be granted');
    const winner = granted(found);
    // While the first is in flight, a twin is never granted, even with capacity free.
    expect((await core.reserve(request({ requestKey: 'turn:s1:k1', waitMs: 0 }))).kind).not.toBe(
      'granted',
    );
    await core.commit({
      reservationId: winner.reservationId,
      outcome: 'success',
      latencyMs: 1,
      result: { text: 'answer' },
    });
    expect(await core.reserve(request({ requestKey: 'turn:s1:k1', waitMs: 0 }))).toMatchObject({
      kind: 'cached',
      result: { text: 'answer' },
    });
  });

  it('lets a duplicate proceed when the first attempt failed', async () => {
    const { core } = setup();
    const first = granted(await core.reserve(request({ requestKey: 'k' })));
    const duplicate = core.reserve(
      request({ requestKey: 'k', waitMs: 5000, candidates: [candidate('groq:b')] }),
    );
    await core.commit({
      reservationId: first.reservationId,
      outcome: 'failure',
      failure: 'timeout',
      latencyMs: 10,
    });
    expect((await duplicate).kind).toBe('granted');
  });

  it('enforces the global daily limit and per-workshop budgets', async () => {
    const { core } = setup({ budgets: { workshop: 2 } });
    for (let i = 0; i < 2; i += 1) {
      const r = granted(
        await core.reserve(request({ budgetKeys: ['workshop:w1'], sessionKey: `s${i}` })),
      );
      await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 1 });
    }
    expect(await core.reserve(request({ budgetKeys: ['workshop:w1'] }))).toMatchObject({
      kind: 'denied',
      reason: 'budget_exhausted',
    });
    expect((await core.reserve(request({ budgetKeys: ['workshop:w2'] }))).kind).toBe('granted');

    const tiny = setup({ global: { concurrency: 10, requestsPerDay: 1 } }).core;
    const r = granted(await tiny.reserve(request()));
    await tiny.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 1 });
    expect(await tiny.reserve(request())).toMatchObject({ reason: 'budget_exhausted' });
  });

  it('charges the total request budget of a workshop across days, and keeps it after a restart', async () => {
    const { core, clock, storage } = setup();
    const total = [{ key: 'workshop-total:w1', limit: 3 }];
    for (let i = 0; i < 2; i += 1) {
      const r = granted(await core.reserve(request({ totalBudgets: total, sessionKey: `s${i}` })));
      await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 1 });
    }
    // The total is cumulative: a new day does not reset it, unlike daily budgets.
    clock.now += 26 * 60 * MINUTE;
    const restarted = new CoordinatorCore(config(), storage, () => clock.now);
    const third = granted(await restarted.reserve(request({ totalBudgets: total })));
    await restarted.commit({
      reservationId: third.reservationId,
      outcome: 'success',
      latencyMs: 1,
    });
    expect(await restarted.reserve(request({ totalBudgets: total }))).toMatchObject({
      kind: 'denied',
      reason: 'budget_exhausted',
    });
    // Other workshops and requests without a total budget are unaffected.
    expect(
      (await restarted.reserve(request({ totalBudgets: [{ key: 'workshop-total:w2', limit: 3 }] })))
        .kind,
    ).toBe('granted');
    expect((await restarted.status()).totals).toContainEqual({
      key: 'workshop-total:w1',
      count: 3,
    });
  });

  it('reports the median and 95th percentile latency of recent successful calls', async () => {
    const { core } = setup();
    for (const latencyMs of [100, 200, 300, 400, 5000]) {
      const r = granted(await core.reserve(request({ sessionKey: `s${latencyMs}` })));
      await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs });
    }
    const model = (await core.status()).models.find((m) => m.modelKey === 'groq:a');
    expect(model).toMatchObject({ latencyP50Ms: 300, latencyP95Ms: 5000 });
    expect(percentile([], 50)).toBeNull();
  });

  it('fails closed with the kill switch, from the environment or at runtime', async () => {
    expect(await setup({ killSwitch: true }).core.reserve(request())).toMatchObject({
      reason: 'kill_switch',
    });
    const { core } = setup();
    await core.setKillSwitch(true);
    expect(await core.reserve(request())).toMatchObject({ kind: 'denied', reason: 'kill_switch' });
    await core.setKillSwitch(false);
    expect((await core.reserve(request())).kind).toBe('granted');
  });
});

describe('coordinator: resumable jobs', () => {
  it('stores a job once, leases it to one processor and lets another resume a stalled one', async () => {
    const { core, clock } = setup();
    const job = await core.jobSubmit('job-1', 'evaluation', { transcript: [] });
    expect(job.status).toBe('queued');
    expect((await core.jobSubmit('job-1', 'evaluation', { other: true })).payload).toEqual({
      transcript: [],
    });

    expect((await core.jobClaim('job-1', 10_000)).claimed).toBe(true);
    expect((await core.jobClaim('job-1', 10_000)).claimed).toBe(false);
    clock.now += 10_001; // the first processor stopped responding
    const resumed = await core.jobClaim('job-1', 10_000);
    expect(resumed).toMatchObject({ claimed: true, job: { attempts: 2 } });

    await core.jobFinish('job-1', { result: { score: 80 } });
    expect(await core.jobGet('job-1')).toMatchObject({ status: 'done', result: { score: 80 } });
    clock.now += 61 * MINUTE;
    expect(await core.jobGet('job-1')).toBeUndefined();
  });

  it('returns a job to the queue when no capacity was available', async () => {
    const { core } = setup();
    await core.jobSubmit('job-2', 'evaluation', {});
    await core.jobClaim('job-2', 10_000);
    await core.jobRelease('job-2');
    expect((await core.jobGet('job-2'))?.status).toBe('queued');
  });
});
