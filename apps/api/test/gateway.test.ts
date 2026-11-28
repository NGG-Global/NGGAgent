import { describe, expect, it } from 'vitest';
import type { DataClassification, ProviderId } from '@ngg/shared';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { AIGateway, GatewayUnavailableError } from '../src/ai/gateway';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import type { ModelProfile } from '../src/ai/settings';
import { ProviderError } from '../src/ai/types';
import type { AIProvider, ChatRequest, ModelRequest, ProviderOutput } from '../src/ai/types';

type Behaviour = (
  request: ModelRequest,
  signal: AbortSignal,
) => Promise<ProviderOutput> | ProviderOutput;

function fakeProvider(
  id: ProviderId,
  behaviour: Behaviour,
  approved: DataClassification[] = ['fictional'],
): AIProvider & { calls: number; inFlight: number; maxInFlight: number; models: string[] } {
  const provider = {
    id,
    kind: 'cloud-free-tier' as const,
    costTier: 'free' as const,
    approvedDataClasses: approved,
    capabilities: {
      multiTurn: true,
      systemInstructions: true,
      streaming: false,
      jsonOutput: 'object' as const,
      usageReporting: true,
      rateLimitHeaders: false,
    },
    calls: 0,
    inFlight: 0,
    maxInFlight: 0,
    models: [] as string[],
    async generate(request: ModelRequest, signal: AbortSignal) {
      provider.calls += 1;
      provider.models.push(request.model);
      provider.inFlight += 1;
      provider.maxInFlight = Math.max(provider.maxInFlight, provider.inFlight);
      try {
        return await behaviour(request, signal);
      } finally {
        provider.inFlight -= 1;
      }
    },
  };
  return provider;
}

const ok =
  (text = 'שלום, אפשר לדבר.') =>
  (request: ModelRequest): ProviderOutput => ({
    text,
    model: request.model,
    simulated: false,
    usage: { inputTokens: 100, outputTokens: 20 },
  });
const fail =
  (
    kind: ConstructorParameters<typeof ProviderError>[0],
    retryAfterMs?: number,
    scope: 'model' | 'provider' = 'model',
  ) =>
  (): ProviderOutput => {
    throw new ProviderError(kind, kind, retryAfterMs, scope);
  };

function model(
  provider: string,
  name: string,
  overrides: Partial<ModelProfile> = {},
): Record<string, unknown> {
  return {
    provider,
    model: name,
    purposes: ['roleplay', 'evaluation'],
    hebrew: 'strong',
    tier: 'standard',
    contextTokens: 128_000,
    maxOutputTokens: 1024,
    json: true,
    limits: { rpm: 30, rpd: 1000, concurrency: 4 },
    ...overrides,
  };
}

const request: ChatRequest = {
  purpose: 'roleplay',
  messages: [
    { role: 'system', content: 'You are a fictional character.' },
    { role: 'user', content: 'שלום' },
  ],
  dataClassification: 'fictional',
  responseFormat: 'text',
  maxOutputTokens: 200,
  temperature: 0.7,
  language: 'he',
  // Gateway mechanics are tested with NGG-authored content (rehearsals), which every approved
  // provider may receive; the participant-text rule has its own tests below.
  nggAuthored: true,
};

function setup(
  providers: AIProvider[],
  models: Record<string, unknown>[],
  env: Record<string, string> = {},
  order: ProviderId[] = ['groq', 'workers-ai', 'gemini', 'openrouter'],
) {
  const settings = parseAiSettings({
    AI_MODELS: JSON.stringify(models),
    AI_QUEUE_WAIT_MS: '0',
    ...env,
  });
  const clock = { now: 1_800_000_000_000 };
  const coordinator = new CoordinatorCore(
    coordinatorConfig(settings),
    new MemoryCoordinatorStorage(),
    () => clock.now,
  );
  const gateway = new AIGateway({
    providers,
    models: settings.models,
    order,
    coordinator,
    timeoutMs: 100,
    maxAttempts: settings.maxAttempts,
    queueWaitMs: settings.queueWaitMs,
    random: () => 0,
  });
  return { gateway, coordinator, clock, settings };
}

describe('AI gateway: routing', () => {
  it('uses the first approved model in the administrator’s provider order', async () => {
    const groq = fakeProvider('groq', ok('from groq'));
    const workers = fakeProvider('workers-ai', ok('from workers'));
    const { gateway } = setup(
      [groq, workers],
      [model('workers-ai', '@cf/x'), model('groq', 'openai/gpt-oss-120b')],
    );
    const result = await gateway.generate(request);
    expect(result).toMatchObject({
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      attempts: 1,
      simulated: false,
    });
  });

  it('skips models without structured output for evaluations, and Hebrew-limited models for Hebrew', async () => {
    const groq = fakeProvider('groq', ok('{"ok":true}'));
    const { gateway } = setup(
      [groq],
      [
        model('groq', 'no-json', { json: false }),
        model('groq', 'weak-hebrew', { hebrew: 'limited' }),
        model('groq', 'good'),
      ],
    );
    await gateway.generate({ ...request, purpose: 'evaluation', responseFormat: 'json' });
    await gateway.generate(request);
    expect(groq.models[0]).toBe('good');
    expect(groq.models).not.toContain('weak-hebrew');
  });

  it('never sends a data class a provider is not approved for', async () => {
    const groq = fakeProvider('groq', ok());
    const { gateway } = setup([groq], [model('groq', 'a')]);
    await expect(
      gateway.generate({ ...request, dataClassification: 'personal' }),
    ).rejects.toMatchObject({
      reason: 'no_model',
    });
    expect(groq.calls).toBe(0);
  });

  it('refuses requests that do not fit the model’s context window', async () => {
    const groq = fakeProvider('groq', ok());
    const { gateway } = setup([groq], [model('groq', 'small', { contextTokens: 1024 })]);
    const long = { ...request, messages: [{ role: 'user' as const, content: 'א'.repeat(5000) }] };
    await expect(gateway.generate(long)).rejects.toMatchObject({ reason: 'no_model' });
  });

  it('adds a reasoning allowance on top of the reply budget and passes the reasoning setting', async () => {
    const seen: ModelRequest[] = [];
    const gemini = fakeProvider('gemini', (req) => {
      seen.push(req);
      return ok()(req);
    });
    const { gateway } = setup(
      [gemini],
      [model('gemini', 'g', { reasoning: 'low', reasoningTokens: 1024 })],
      {},
      ['gemini'],
    );
    await gateway.generate(request);
    expect(seen[0]).toMatchObject({ maxOutputTokens: 200 + 1024, reasoning: 'low' });
  });

  it('fails closed without a coordinator: per-instance memory is never quota state', async () => {
    const groq = fakeProvider('groq', ok());
    const settings = parseAiSettings({ AI_MODELS: JSON.stringify([model('groq', 'a')]) });
    const gateway = new AIGateway({
      providers: [groq],
      models: settings.models,
      order: ['groq'],
      timeoutMs: 100,
    });
    await expect(gateway.generate(request)).rejects.toMatchObject({ reason: 'no_coordinator' });
    expect(groq.calls).toBe(0);
  });

  it('refuses to register a provider that is not free', () => {
    const paid = { ...fakeProvider('groq', ok()), costTier: 'paid' } as unknown as AIProvider;
    expect(() => new AIGateway({ providers: [paid], order: ['groq'], timeoutMs: 100 })).toThrow(
      /not free/,
    );
  });
});

describe('AI gateway: quotas and failures', () => {
  it('fails closed with a retry time when verified free capacity is used up', async () => {
    const groq = fakeProvider('groq', ok());
    const { gateway } = setup([groq], [model('groq', 'a', { limits: { rpm: 2, concurrency: 4 } })]);
    await gateway.generate(request);
    await gateway.generate(request);
    const error = await gateway.generate(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GatewayUnavailableError);
    expect(error).toMatchObject({ reason: 'capacity' });
    expect((error as GatewayUnavailableError).retryAfterMs).toBeGreaterThan(0);
    expect(groq.calls).toBe(2);
  });

  it('handles HTTP 429: fails over within the group and respects Retry-After', async () => {
    let limited = true;
    const groq = fakeProvider('groq', (r) =>
      r.model === 'a' && limited ? fail('rate_limited', 30_000)() : ok()(r),
    );
    const { gateway, clock } = setup([groq], [model('groq', 'a'), model('groq', 'b')]);
    const first = await gateway.generate(request);
    expect(first).toMatchObject({ model: 'b', attempts: 2 });
    limited = false;
    // Model a is cooling down for 30 s: requests go straight to b.
    expect((await gateway.generate(request)).model).toBe('b');
    clock.now += 30_001;
    expect((await gateway.generate(request)).model).toBe('a');
  });

  it('bounds retries: at most the configured number of model attempts', async () => {
    const groq = fakeProvider('groq', fail('unavailable'));
    const { gateway } = setup([groq], [model('groq', 'a'), model('groq', 'b'), model('groq', 'c')]);
    await expect(gateway.generate(request)).rejects.toMatchObject({ reason: 'all_failed' });
    expect(groq.calls).toBe(2);
  });

  it('does not retry a request the provider rejected as malformed', async () => {
    const groq = fakeProvider('groq', fail('bad_request'));
    const { gateway } = setup([groq], [model('groq', 'a'), model('groq', 'b')]);
    await expect(gateway.generate(request)).rejects.toBeInstanceOf(GatewayUnavailableError);
    expect(groq.calls).toBe(1);
  });

  it('treats output that fails validation as a failure and tries another model once', async () => {
    const groq = fakeProvider('groq', (r) =>
      ok(r.model === 'a' ? 'not json' : '{"criteria":[]}')(r),
    );
    const { gateway } = setup([groq], [model('groq', 'a'), model('groq', 'b')]);
    const result = await gateway.generate(
      { ...request, purpose: 'evaluation', responseFormat: 'json' },
      { accept: (text) => text.startsWith('{') },
    );
    expect(result.model).toBe('b');
  });

  it('opens the circuit for a failing model so later requests skip it', async () => {
    const groq = fakeProvider('groq', (r) => (r.model === 'a' ? fail('unavailable')() : ok()(r)));
    const { gateway, coordinator } = setup([groq], [model('groq', 'a'), model('groq', 'b')]);
    for (let i = 0; i < 3; i += 1) await gateway.generate(request);
    groq.models.length = 0;
    await gateway.generate(request);
    expect(groq.models).toEqual(['b']);
    expect((await coordinator.status()).models.find((m) => m.modelKey === 'groq:a')?.circuit).toBe(
      'open',
    );
  });

  it('times out a slow provider and moves on', async () => {
    const slow = fakeProvider('groq', (r, signal) =>
      r.model === 'a'
        ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
        : ok()(r),
    );
    const { gateway } = setup([slow], [model('groq', 'a'), model('groq', 'b')]);
    expect((await gateway.generate(request)).model).toBe('b');
  });

  it('stops immediately when the caller cancels, without retrying', async () => {
    const controller = new AbortController();
    const groq = fakeProvider(
      'groq',
      (_r, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
          setTimeout(() => controller.abort(), 5);
        }),
    );
    const { gateway, coordinator } = setup([groq], [model('groq', 'a'), model('groq', 'b')]);
    await expect(gateway.generate(request, { signal: controller.signal })).rejects.toBeInstanceOf(
      GatewayUnavailableError,
    );
    expect(groq.calls).toBe(1);
    expect((await coordinator.status()).global.inFlight).toBe(0);
  });

  it('keeps concurrent calls within the configured concurrency, whatever the load', async () => {
    const groq = fakeProvider(
      'groq',
      (r) => new Promise((resolve) => setTimeout(() => resolve(ok()(r)), 10)),
    );
    const { gateway } = setup(
      [groq],
      [model('groq', 'a', { limits: { rpm: 1000, concurrency: 3 } })],
      { AI_QUEUE_WAIT_MS: '5000' },
    );
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) => gateway.generate(request, { sessionKey: `p${i}` })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(12);
    expect(groq.maxInFlight).toBeLessThanOrEqual(3);
  });

  it('calls the provider once for duplicate requests with the same idempotency key', async () => {
    const groq = fakeProvider(
      'groq',
      (r) => new Promise((resolve) => setTimeout(() => resolve(ok('תשובה אחת')(r)), 10)),
    );
    const { gateway } = setup([groq], [model('groq', 'a')], { AI_QUEUE_WAIT_MS: '5000' });
    const [a, b] = await Promise.all([
      gateway.generate(request, { requestKey: 'turn-7' }),
      gateway.generate(request, { requestKey: 'turn-7' }),
    ]);
    expect(a.text).toBe('תשובה אחת');
    expect(b.text).toBe('תשובה אחת');
    expect(groq.calls).toBe(1);
    expect((await gateway.generate(request, { requestKey: 'turn-7' })).attempts).toBe(0);
    expect(groq.calls).toBe(1);
  });

  it('honours the kill switch and daily budgets', async () => {
    const groq = fakeProvider('groq', ok());
    const killed = setup([groq], [model('groq', 'a')], { AI_KILL_SWITCH: 'true' });
    await expect(killed.gateway.generate(request)).rejects.toMatchObject({ reason: 'kill_switch' });
    const budget = setup([groq], [model('groq', 'a')], { AI_STUDIO_DAILY_LIMIT: '1' });
    await budget.gateway.generate(request, { budgetKeys: ['studio:org'] });
    await expect(
      budget.gateway.generate(request, { budgetKeys: ['studio:org'] }),
    ).rejects.toMatchObject({
      reason: 'budget_exhausted',
    });
    expect(groq.calls).toBe(1);
  });
});

describe("AI gateway: participants' text", () => {
  it("never sends participants' text to a provider whose free tier reviews content", async () => {
    const gemini = fakeProvider('gemini', ok('gemini'));
    const groq = fakeProvider('groq', ok('groq'));
    const { gateway } = setup([gemini, groq], [model('gemini', 'g'), model('groq', 'a')], {}, [
      'gemini',
      'groq',
    ]);
    const participant: ChatRequest = { ...request, nggAuthored: undefined };
    // Gemini is first in the order, but a participant's message goes to Groq.
    expect(gateway.plan(participant).map((c) => c.profile.provider)).toEqual(['groq']);
    expect((await gateway.generate(participant)).provider).toBe('groq');
    expect(gemini.calls).toBe(0);
    // NGG's own rehearsal content may still use Gemini.
    expect((await gateway.generate(request)).provider).toBe('gemini');
  });

  it('waits rather than use a reviewing provider when nothing else can serve', async () => {
    const gemini = fakeProvider('gemini', ok('gemini'));
    const { gateway } = setup([gemini], [model('gemini', 'g')], {}, ['gemini']);
    await expect(gateway.generate({ ...request, nggAuthored: undefined })).rejects.toBeInstanceOf(
      GatewayUnavailableError,
    );
    expect(gemini.calls).toBe(0);
  });
});

describe('AI gateway: conversation affinity', () => {
  it('keeps a conversation on one model and never moves it to a different privacy policy', async () => {
    const groqDown = { value: false };
    const groq = fakeProvider('groq', (r) =>
      groqDown.value ? fail('unavailable')() : ok('groq')(r),
    );
    const gemini = fakeProvider('gemini', ok('gemini'));
    const { gateway } = setup([groq, gemini], [model('groq', 'a'), model('gemini', 'g')], {}, [
      'groq',
      'gemini',
    ]);
    const conversation = { ...request, affinityKey: 'session-1' };
    expect((await gateway.generate(conversation)).provider).toBe('groq');
    groqDown.value = true;
    // Gemini's free tier has a different privacy policy: the conversation is not moved there.
    await expect(gateway.generate(conversation)).rejects.toBeInstanceOf(GatewayUnavailableError);
    expect(gemini.calls).toBe(0);
    // A new conversation may start on Gemini.
    expect((await gateway.generate({ ...request, affinityKey: 'session-2' })).provider).toBe(
      'gemini',
    );
  });

  it('fails over to a compatible model and says so', async () => {
    const down = { value: false };
    const groq = fakeProvider('groq', (r) =>
      down.value && r.model === 'a' ? fail('unavailable')() : ok()(r),
    );
    const { gateway } = setup([groq], [model('groq', 'a'), model('groq', 'b')]);
    const conversation = { ...request, affinityKey: 'session-3' };
    expect((await gateway.generate(conversation)).model).toBe('a');
    down.value = true;
    expect(await gateway.generate(conversation)).toMatchObject({ model: 'b', failover: true });
  });
});
