import { describe, expect, it, vi } from 'vitest';
import type { DataClassification, ProviderId } from '@ngg/shared';
import { AIGateway, GatewayUnavailableError } from '../src/ai/gateway';
import { InMemoryAffinityStore, InMemoryQuotaGuard } from '../src/ai/stores';
import { ProviderError } from '../src/ai/types';
import type { AIProvider, ChatRequest, ProviderOutput } from '../src/ai/types';

function fakeProvider(
  id: ProviderId,
  behaviour: (request: ChatRequest) => Promise<ProviderOutput> | ProviderOutput,
  approved: DataClassification[] = ['fictional'],
): AIProvider & { calls: number } {
  const provider = {
    id,
    kind: 'cloud-free-tier' as const,
    costTier: 'free' as const,
    approvedDataClasses: approved,
    calls: 0,
    async generate(request: ChatRequest) {
      provider.calls += 1;
      return behaviour(request);
    },
  };
  return provider;
}

const ok = (text: string) => () => ({ text, model: 'test-model', simulated: false });
const fail = (kind: ConstructorParameters<typeof ProviderError>[0]) => () => {
  throw new ProviderError(kind, kind);
};

const baseRequest: ChatRequest = {
  purpose: 'roleplay',
  messages: [{ role: 'user', content: 'hello' }],
  dataClassification: 'fictional',
  responseFormat: 'text',
  maxOutputTokens: 200,
  temperature: 0.5,
};

function makeGateway(providers: AIProvider[], order: ProviderId[], now = () => 0) {
  return new AIGateway({
    providers,
    order,
    quota: new InMemoryQuotaGuard(),
    affinity: new InMemoryAffinityStore(),
    timeoutMs: 50,
    now,
  });
}

describe('AIGateway', () => {
  it('uses the first provider in the configured order', async () => {
    const gateway = makeGateway(
      [fakeProvider('groq', ok('from groq')), fakeProvider('gemini', ok('from gemini'))],
      ['gemini', 'groq'],
    );
    const result = await gateway.generate(baseRequest);
    expect(result.provider).toBe('gemini');
    expect(result.attempts).toBe(1);
  });

  it('falls back on a retryable failure and cools the failed provider down', async () => {
    let time = 0;
    const limited = fakeProvider('gemini', fail('rate_limited'));
    const backup = fakeProvider('groq', ok('backup'));
    const gateway = makeGateway([limited, backup], ['gemini', 'groq'], () => time);

    const first = await gateway.generate(baseRequest);
    expect(first.provider).toBe('groq');
    expect(first.attempts).toBe(2);

    // Within the cooldown window the rate-limited provider is not called again.
    time = 30_000;
    await gateway.generate(baseRequest);
    expect(limited.calls).toBe(1);

    // After the window it becomes eligible again.
    time = 61_000;
    await gateway.generate(baseRequest);
    expect(limited.calls).toBe(2);
  });

  it('never sends a data class to a provider not approved for it', async () => {
    const external = fakeProvider('gemini', ok('external'), ['fictional']);
    const gateway = makeGateway([external], ['gemini']);
    await expect(
      gateway.generate({ ...baseRequest, dataClassification: 'personal' }),
    ).rejects.toBeInstanceOf(GatewayUnavailableError);
    expect(external.calls).toBe(0);
  });

  it('ignores registered providers that are not in the configured order', async () => {
    const unlisted = fakeProvider('openrouter', ok('unlisted'));
    const gateway = makeGateway([unlisted, fakeProvider('groq', ok('listed'))], ['groq']);
    expect((await gateway.generate(baseRequest)).provider).toBe('groq');
    expect(unlisted.calls).toBe(0);
  });

  it('keeps a conversation on the provider that served it (session affinity)', async () => {
    let geminiDown = true;
    const gemini = fakeProvider('gemini', () => {
      if (geminiDown) throw new ProviderError('unavailable', 'down');
      return { text: 'gemini', model: 'm', simulated: false };
    });
    const groq = fakeProvider('groq', ok('groq'));
    let time = 0;
    const gateway = makeGateway([gemini, groq], ['gemini', 'groq'], () => time);

    const request = { ...baseRequest, affinityKey: 'session-1' };
    expect((await gateway.generate(request)).provider).toBe('groq');

    geminiDown = false;
    time = 10 * 60_000; // gemini cooldown has expired
    expect(gateway.plan(request)).toEqual(['groq', 'gemini']);
    expect((await gateway.generate(request)).provider).toBe('groq');
    expect(gateway.plan({ ...baseRequest, affinityKey: 'session-2' })).toEqual(['gemini', 'groq']);
  });

  it('treats output rejected by the accept check as a failure and falls back', async () => {
    const gateway = makeGateway(
      [fakeProvider('gemini', ok('LEAK')), fakeProvider('groq', ok('fine'))],
      ['gemini', 'groq'],
    );
    const result = await gateway.generate(baseRequest, {
      accept: (text) => !text.includes('LEAK'),
    });
    expect(result.text).toBe('fine');
  });

  it('reports every attempt when all providers fail', async () => {
    const gateway = makeGateway(
      [fakeProvider('gemini', fail('quota_exhausted')), fakeProvider('groq', fail('unavailable'))],
      ['gemini', 'groq'],
    );
    const error = await gateway.generate(baseRequest).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GatewayUnavailableError);
    expect((error as GatewayUnavailableError).attempts).toEqual([
      { provider: 'gemini', failure: 'quota_exhausted' },
      { provider: 'groq', failure: 'unavailable' },
    ]);
  });

  it('times out slow providers and moves on', async () => {
    const slow = fakeProvider('gemini', () => new Promise<ProviderOutput>(() => undefined));
    const gateway = makeGateway([slow, fakeProvider('groq', ok('fast'))], ['gemini', 'groq']);
    const result = await gateway.generate(baseRequest);
    expect(result.provider).toBe('groq');
  });

  it('caps the output token budget', async () => {
    const spy = vi.fn((_request: ChatRequest): ProviderOutput => ({
      text: 'x',
      model: 'm',
      simulated: false,
    }));
    const gateway = new AIGateway({
      providers: [fakeProvider('groq', spy)],
      order: ['groq'],
      quota: new InMemoryQuotaGuard(),
      affinity: new InMemoryAffinityStore(),
      timeoutMs: 50,
      maxOutputTokensCeiling: 100,
    });
    await gateway.generate({ ...baseRequest, maxOutputTokens: 5000 });
    expect(spy.mock.calls[0]?.[0].maxOutputTokens).toBe(100);
  });

  it('refuses to register a provider that is not free', () => {
    const paid = { ...fakeProvider('gemini', ok('x')), costTier: 'paid' } as unknown as AIProvider;
    expect(() => makeGateway([paid], ['gemini'])).toThrow(/not free/);
  });
});

describe('InMemoryAffinityStore', () => {
  it('evicts the oldest entry beyond capacity', () => {
    const store = new InMemoryAffinityStore(2);
    store.set('a', 'groq');
    store.set('b', 'groq');
    store.set('c', 'groq');
    expect(store.get('a')).toBeUndefined();
    expect(store.get('c')).toBe('groq');
  });
});
