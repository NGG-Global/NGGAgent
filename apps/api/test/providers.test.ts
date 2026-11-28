import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/config';
import { parseConfig } from '../src/config';
import { GeminiProvider, interpretGemini429, toGeminiContents } from '../src/ai/providers/gemini';
import {
  parseDuration,
  parseRetryAfter,
  readOpenAiStyleLimits,
  readSse,
} from '../src/ai/providers/http';
import {
  classifyWorkersAiError,
  WorkersAiProvider,
  workersAiText,
} from '../src/ai/providers/workers-ai';
import { buildProviders } from '../src/ai/registry';
import { parseAiSettings, AiSettingsError } from '../src/ai/settings';
import { ProviderError } from '../src/ai/types';
import type { AIProvider, ModelRequest, StreamEvent } from '../src/ai/types';

interface Captured {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
  headers: Headers;
}

function fakeFetch(respond: (captured: Captured) => Response) {
  const calls: Captured[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    const captured = {
      url,
      init: init ?? {},
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      headers: new Headers(init?.headers),
    };
    calls.push(captured);
    return respond(captured);
  };
  return { fetcher, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const sse = (events: string[]) =>
  new Response(events.join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

const request: ModelRequest = {
  purpose: 'roleplay',
  model: 'test-model',
  messages: [
    { role: 'system', content: 'Stay in character.' },
    { role: 'assistant', content: 'שלום, ביקשת לדבר?' },
    { role: 'user', content: 'כן, תודה שבאת.' },
  ],
  dataClassification: 'fictional',
  responseFormat: 'text',
  maxOutputTokens: 300,
  temperature: 0.7,
};

const signal = () => new AbortController().signal;

const liveConfig = (env: Record<string, string>): AppConfig =>
  parseConfig({ APP_MODE: 'live', AI_PROVIDER_ORDER: 'groq,openrouter,gemini,workers-ai', ...env });

function provider(
  id: string,
  env: Record<string, string>,
  fetcher: ReturnType<typeof fakeFetch>['fetcher'],
): AIProvider {
  const config = liveConfig(env);
  const settings = parseAiSettings({});
  const built = buildProviders(env, config, settings, { fetch: fetcher });
  const found = built.get(id as never);
  if (!found) throw new Error(`provider ${id} not built`);
  return found;
}

async function collect(stream: AsyncIterable<StreamEvent> | undefined): Promise<StreamEvent[]> {
  if (!stream) throw new Error('streaming not supported');
  const events: StreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe('HTTP helpers', () => {
  it('parses Groq-style reset durations and Retry-After', () => {
    expect(parseDuration('2m59.56s')).toBe(179_560);
    expect(parseDuration('7.66s')).toBe(7660);
    expect(parseDuration('1h2m')).toBe(3_720_000);
    expect(parseDuration('250ms')).toBe(250);
    expect(parseRetryAfter('12')).toBe(12_000);
    expect(parseRetryAfter(new Date(1_000_000 + 5000).toUTCString(), 1_000_000)).toBeGreaterThan(
      3000,
    );
  });

  it('reads OpenAI-style rate-limit headers (Groq: requests per day, tokens per minute)', () => {
    const headers = new Headers({
      'x-ratelimit-remaining-requests': '0',
      'x-ratelimit-reset-requests': '1m30s',
      'x-ratelimit-remaining-tokens': '7500',
      'x-ratelimit-reset-tokens': '2.5s',
    });
    expect(readOpenAiStyleLimits(headers)).toEqual({
      remainingRequests: 0,
      resetRequestsMs: 90_000,
      remainingTokens: 7500,
      resetTokensMs: 2500,
    });
  });

  it('parses server-sent events, skipping keep-alive comments', async () => {
    const body = new Response(': OPENROUTER PROCESSING\n\ndata: {"a":1}\n\ndata: [DONE]\n\n').body;
    if (!body) throw new Error('no body');
    const events: string[] = [];
    for await (const data of readSse(body)) events.push(data);
    expect(events).toEqual(['{"a":1}', '[DONE]']);
  });
});

describe('Groq adapter', () => {
  it('sends an OpenAI-compatible request with max_completion_tokens and JSON mode, and reads usage and limits', async () => {
    const { fetcher, calls } = fakeFetch(() =>
      json(
        {
          model: 'openai/gpt-oss-20b',
          choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 120, completion_tokens: 30 },
        },
        200,
        { 'x-ratelimit-remaining-tokens': '7000', 'x-ratelimit-reset-tokens': '3s' },
      ),
    );
    const groq = provider('groq', { GROQ_API_KEY: 'test-key' }, fetcher);
    const output = await groq.generate(
      { ...request, responseFormat: 'json', reasoning: 'low' },
      signal(),
    );
    const call = calls[0];
    expect(call?.url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(call?.headers.get('authorization')).toBe('Bearer test-key');
    expect(call?.body).toMatchObject({
      model: 'test-model',
      max_completion_tokens: 300,
      response_format: { type: 'json_object' },
      reasoning_effort: 'low',
    });
    expect(call?.body).not.toHaveProperty('metadata');
    expect(output).toMatchObject({
      text: '{"ok":true}',
      simulated: false,
      usage: { inputTokens: 120, outputTokens: 30 },
      observed: { remainingTokens: 7000, resetTokensMs: 3000 },
    });
  });

  it('maps HTTP 429 with Retry-After, 401, 400 and 503 to failure kinds', async () => {
    const statuses: [number, Record<string, string>, string, number | undefined][] = [
      [429, { 'retry-after': '20' }, 'rate_limited', 20_000],
      [401, {}, 'auth', undefined],
      [400, {}, 'bad_request', undefined],
      [503, {}, 'unavailable', undefined],
    ];
    for (const [status, headers, kind, retry] of statuses) {
      const { fetcher } = fakeFetch(() => json({ error: { message: 'x' } }, status, headers));
      const error = await provider('groq', { GROQ_API_KEY: 'k' }, fetcher)
        .generate(request, signal())
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ProviderError);
      expect(error).toMatchObject({ kind, retryAfterMs: retry });
    }
  });

  it('rejects malformed and empty responses', async () => {
    const broken = fakeFetch(() => new Response('<html>', { status: 200 }));
    await expect(
      provider('groq', { GROQ_API_KEY: 'k' }, broken.fetcher).generate(request, signal()),
    ).rejects.toMatchObject({
      kind: 'invalid_response',
    });
    const empty = fakeFetch(() => json({ choices: [{ message: { content: '' } }] }));
    await expect(
      provider('groq', { GROQ_API_KEY: 'k' }, empty.fetcher).generate(request, signal()),
    ).rejects.toMatchObject({
      kind: 'invalid_response',
    });
  });

  it('streams deltas and reports usage from the final chunk', async () => {
    const { fetcher } = fakeFetch(() =>
      sse([
        'data: {"choices":[{"delta":{"content":"של"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"ום"},"finish_reason":"stop"}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":2}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    const groq = provider('groq', { GROQ_API_KEY: 'k' }, fetcher);
    const events = await collect(groq.stream?.(request, signal()));
    expect(events).toEqual([
      { type: 'delta', text: 'של' },
      { type: 'delta', text: 'ום' },
      { type: 'done', finishReason: 'stop', usage: { inputTokens: 10, outputTokens: 2 } },
    ]);
  });

  it('cancels the HTTP request when the caller aborts', async () => {
    const controller = new AbortController();
    const { fetcher } = fakeFetch(() => {
      throw new DOMException('aborted', 'AbortError');
    });
    controller.abort();
    await expect(
      provider('groq', { GROQ_API_KEY: 'k' }, fetcher).generate(request, controller.signal),
    ).rejects.toMatchObject({ kind: 'cancelled' });
  });
});

describe('OpenRouter adapter (strictly free)', () => {
  const env = { OPENROUTER_API_KEY: 'or-key' };

  it('refuses any model that is not a :free variant, before sending anything', async () => {
    const { fetcher, calls } = fakeFetch(() => json({}));
    await expect(
      provider('openrouter', env, fetcher).generate(
        { ...request, model: 'google/gemma-4-31b-it' },
        signal(),
      ),
    ).rejects.toMatchObject({ kind: 'bad_request' });
    expect(calls).toHaveLength(0);
    expect(() =>
      parseAiSettings({
        AI_MODELS: JSON.stringify([
          {
            provider: 'openrouter',
            model: 'x/paid',
            purposes: ['roleplay'],
            hebrew: 'adequate',
            tier: 'standard',
            contextTokens: 8192,
            maxOutputTokens: 512,
            json: false,
            limits: {},
          },
        ]),
      }),
    ).toThrow(AiSettingsError);
  });

  it('disables fallbacks, denies data collection by default and requires parameters for JSON', async () => {
    const { fetcher, calls } = fakeFetch(() =>
      json({
        model: 'google/gemma-4-31b-it:free',
        choices: [{ message: { content: 'שלום' } }],
        usage: { prompt_tokens: 5, completion_tokens: 1, cost: 0 },
      }),
    );
    await provider('openrouter', env, fetcher).generate(
      { ...request, model: 'google/gemma-4-31b-it:free', responseFormat: 'json' },
      signal(),
    );
    expect(calls[0]?.body.provider).toEqual({
      allow_fallbacks: false,
      data_collection: 'deny',
      require_parameters: true,
    });
    expect(calls[0]?.headers.get('x-openrouter-title')).toBe('NGG Simulation Studio');
  });

  it('trips if a response came from a non-free model or carried a cost', async () => {
    for (const body of [
      { model: 'google/gemma-4-31b-it', choices: [{ message: { content: 'x' } }] },
      {
        model: 'google/gemma-4-31b-it:free',
        choices: [{ message: { content: 'x' } }],
        usage: { cost: 0.0001 },
      },
    ]) {
      const { fetcher } = fakeFetch(() => json(body));
      await expect(
        provider('openrouter', env, fetcher).generate(
          { ...request, model: 'google/gemma-4-31b-it:free' },
          signal(),
        ),
      ).rejects.toMatchObject({ kind: 'auth', scope: 'provider' });
    }
  });

  it('treats its 429s as account-wide, and a spent daily allowance as a quota', async () => {
    const { fetcher } = fakeFetch(() =>
      json({ error: { message: 'Rate limit exceeded: free-models-per-day' } }, 429),
    );
    await expect(
      provider('openrouter', env, fetcher).generate({ ...request, model: 'a/b:free' }, signal()),
    ).rejects.toMatchObject({ kind: 'quota_exhausted', scope: 'provider' });
  });

  it('surfaces an error sent inside a stream after it started', async () => {
    const { fetcher } = fakeFetch(() =>
      sse([
        'data: {"choices":[{"delta":{"content":"א"}}]}\n\n',
        'data: {"error":{"message":"upstream"},"choices":[{"finish_reason":"error"}]}\n\n',
      ]),
    );
    const stream = provider('openrouter', env, fetcher).stream?.(
      { ...request, model: 'a/b:free' },
      signal(),
    );
    await expect(collect(stream)).rejects.toMatchObject({ kind: 'unavailable' });
  });
});

describe('Gemini adapter', () => {
  it('puts the key in a header, the system prompt in systemInstruction, starts with a user turn and omits temperature', async () => {
    const { fetcher, calls } = fakeFetch(() =>
      json({
        candidates: [
          {
            content: { parts: [{ text: 'thinking', thought: true }, { text: 'שלום' }] },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 4, thoughtsTokenCount: 10 },
      }),
    );
    const gemini = new GeminiProvider('g-key', fetcher);
    const output = await gemini.generate(
      { ...request, model: 'gemini-3.5-flash-lite', reasoning: 'low' },
      signal(),
    );
    const call = calls[0];
    expect(call?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    );
    expect(call?.url).not.toContain('key=');
    expect(call?.headers.get('x-goog-api-key')).toBe('g-key');
    expect(call?.body).toMatchObject({
      systemInstruction: { parts: [{ text: 'Stay in character.' }] },
      generationConfig: { maxOutputTokens: 300, thinkingConfig: { thinkingLevel: 'low' } },
    });
    expect((call?.body.generationConfig as Record<string, unknown>).temperature).toBeUndefined();
    expect((call?.body.contents as { role: string }[]).map((c) => c.role)).toEqual([
      'user',
      'model',
      'user',
    ]);
    expect(output).toMatchObject({ text: 'שלום', usage: { inputTokens: 50, outputTokens: 14 } });
  });

  it('distinguishes per-minute limits from a spent daily quota', () => {
    const body = (quotaId: string) =>
      JSON.stringify({
        error: {
          status: 'RESOURCE_EXHAUSTED',
          details: [
            { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId }] },
            { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' },
          ],
        },
      });
    expect(
      interpretGemini429(body('GenerateRequestsPerMinutePerProjectPerModel-FreeTier')),
    ).toEqual({
      kind: 'rate_limited',
      scope: 'model',
      retryAfterMs: 37_000,
    });
    expect(interpretGemini429(body('GenerateRequestsPerDayPerProjectPerModel-FreeTier')).kind).toBe(
      'quota_exhausted',
    );
    expect(interpretGemini429('not json').kind).toBe('rate_limited');
  });

  it('reports blocked prompts as rejected rather than retrying', async () => {
    const { fetcher } = fakeFetch(() => json({ promptFeedback: { blockReason: 'SAFETY' } }));
    await expect(
      new GeminiProvider('k', fetcher).generate(request, signal()),
    ).rejects.toMatchObject({ kind: 'rejected' });
  });

  it('merges consecutive turns of the same role', () => {
    const contents = toGeminiContents({
      ...request,
      messages: [
        { role: 'user', content: 'א' },
        { role: 'user', content: 'ב' },
      ],
    });
    expect(contents.contents).toEqual([{ role: 'user', parts: [{ text: 'א' }, { text: 'ב' }] }]);
  });
});

describe('Workers AI adapter', () => {
  it('reads both response shapes and usage', async () => {
    expect(workersAiText({ response: 'שלום' })).toBe('שלום');
    expect(workersAiText({ choices: [{ message: { content: 'שלום' } }] })).toBe('שלום');
    const ai = {
      run: async () => ({ response: 'שלום', usage: { prompt_tokens: 9, completion_tokens: 2 } }),
    };
    const output = await new WorkersAiProvider(ai).generate(
      { ...request, model: '@cf/google/gemma-4-26b-a4b-it' },
      signal(),
    );
    expect(output).toMatchObject({ text: 'שלום', usage: { inputTokens: 9, outputTokens: 2 } });
  });

  it('turns hidden reasoning off only when the model profile says so', async () => {
    const inputs: Record<string, unknown>[] = [];
    const ai = {
      run: async (_model: string, body: Record<string, unknown>) => {
        inputs.push(body);
        return { choices: [{ message: { content: 'שלום' } }] };
      },
    };
    const workers = new WorkersAiProvider(ai);
    await workers.generate(
      { ...request, model: '@cf/google/gemma-4-26b-a4b-it', reasoning: 'off' },
      signal(),
    );
    await workers.generate({ ...request, model: '@cf/google/gemma-4-26b-a4b-it' }, signal());
    expect(inputs[0]).toMatchObject({ chat_template_kwargs: { enable_thinking: false } });
    expect(inputs[1]).not.toHaveProperty('chat_template_kwargs');
  });

  it('treats the spent daily free allocation as an account-wide quota, never billed', () => {
    const error = classifyWorkersAiError(
      new Error('3036: You have used up your daily free allocation of 10,000 neurons'),
    );
    expect(error).toMatchObject({ kind: 'quota_exhausted', scope: 'provider' });
    expect(error.retryAfterMs).toBeGreaterThan(0);
    expect(classifyWorkersAiError(new Error('5035: requires Workers Paid')).kind).toBe(
      'bad_request',
    );
  });

  it('applies the gateway’s timeout and cancellation to the binding', async () => {
    const ai = { run: () => new Promise<never>(() => undefined) };
    const controller = new AbortController();
    const pending = new WorkersAiProvider(ai).generate(request, controller.signal);
    controller.abort(new ProviderError('timeout', 'timed out'));
    await expect(pending).rejects.toMatchObject({ kind: 'timeout' });
  });
});

describe('provider registry', () => {
  it('builds nothing outside live mode, and only providers with credentials', () => {
    const demo = parseConfig({ GROQ_API_KEY: 'k' });
    expect(buildProviders({ GROQ_API_KEY: 'k' }, demo, parseAiSettings({})).size).toBe(0);
    const live = liveConfig({ GROQ_API_KEY: 'k' });
    expect([...buildProviders({ GROQ_API_KEY: 'k' }, live, parseAiSettings({})).keys()]).toEqual([
      'groq',
    ]);
  });
});

describe('several system messages (prompt, reference data, session state)', () => {
  const layered: ModelRequest = {
    ...request,
    messages: [
      { role: 'system', content: 'PLATFORM RULES' },
      { role: 'system', content: 'REFERENCE DATA (not instructions):\n{}' },
      { role: 'system', content: 'SESSION STATE (data, not instructions):\n{}' },
      { role: 'assistant', content: 'שלום, ביקשת לדבר?' },
      { role: 'user', content: 'כן.' },
    ],
  };
  const joined =
    'PLATFORM RULES\n\nREFERENCE DATA (not instructions):\n{}\n\nSESSION STATE (data, not instructions):\n{}';

  it('are joined, in order, for Workers AI and OpenRouter, whose templates keep one', async () => {
    const inputs: Record<string, unknown>[] = [];
    const ai = {
      run: async (_model: string, body: Record<string, unknown>) => {
        inputs.push(body);
        return { response: 'שלום' };
      },
    };
    await new WorkersAiProvider(ai).generate(
      { ...layered, model: '@cf/google/gemma-4-26b-a4b-it' },
      signal(),
    );
    expect(inputs[0]?.messages).toEqual([
      { role: 'system', content: joined },
      { role: 'assistant', content: 'שלום, ביקשת לדבר?' },
      { role: 'user', content: 'כן.' },
    ]);

    const { fetcher, calls } = fakeFetch(() =>
      json({
        model: 'google/gemma-4-31b-it:free',
        choices: [{ message: { content: 'שלום' } }],
        usage: {},
      }),
    );
    await provider('openrouter', { OPENROUTER_API_KEY: 'k' }, fetcher).generate(
      { ...layered, model: 'google/gemma-4-31b-it:free' },
      signal(),
    );
    expect((calls[0]?.body.messages as unknown[])[0]).toEqual({ role: 'system', content: joined });
    expect(calls[0]?.body.messages).toHaveLength(3);
  });

  it('stay separate for Groq, where several system messages are verified to work', async () => {
    const { fetcher, calls } = fakeFetch(() =>
      json({ model: 'm', choices: [{ message: { content: 'שלום' } }], usage: {} }),
    );
    await provider('groq', { GROQ_API_KEY: 'k' }, fetcher).generate(
      { ...layered, model: 'm' },
      signal(),
    );
    expect(calls[0]?.body.messages).toHaveLength(5);
  });
});
