import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AiAdminStatusSchema,
  ApiErrorSchema,
  EvaluationResponseSchema,
  ProviderTestResultSchema,
  RehearsalJobSchema,
  TurnResponseSchema,
} from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import { TEMPLATES } from '../src/templates';
import {
  createMember,
  createOrg,
  openProject,
  provisionProfile,
  addMember,
  createAuthUser,
} from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';
import { FakeSupabaseAuth, SUPABASE_URL, testConnector } from './support/supabase';

const ORIGIN = 'http://localhost';
const template = TEMPLATES[0];
if (!template) throw new Error('template missing');
const definition = template.definition;
const criteriaIds = definition.evaluation.criteria.map((c) => c.id);

const MODEL = {
  provider: 'groq',
  model: 'openai/gpt-oss-120b',
  purposes: ['roleplay', 'evaluation'],
  hebrew: 'adequate',
  tier: 'standard',
  contextTokens: 131072,
  maxOutputTokens: 2048,
  json: true,
  limits: { rpm: 3, rpd: 100, concurrency: 4 },
};

/** A stand-in for Groq's chat completions endpoint. */
class FakeGroq {
  calls: Record<string, unknown>[] = [];
  status = 200;

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    this.calls.push(body);
    if (this.status !== 200) {
      return new Response(JSON.stringify({ error: { message: 'x' } }), {
        status: this.status,
        headers: { 'retry-after': '30' },
      });
    }
    const json = (body.response_format as { type?: string } | undefined)?.type === 'json_object';
    const content = json
      ? JSON.stringify({
          criteria: criteriaIds.map((criterionId) => ({
            criterionId,
            score: 72,
            evidence: 'ציטוט',
            evidenceRefs: [2],
            suggestion: 'המשך כך.',
          })),
          summary: 'סיכום.',
          strengths: [],
          improvements: [],
          criticalMistakes: [],
        })
      : 'אני מבינה. מה בדיוק קרה?';
    return new Response(
      JSON.stringify({
        model: body.model,
        choices: [{ message: { content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 800, completion_tokens: 40 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
}

describe('live AI gateway behind the studio and admin APIs', () => {
  let db: TestDatabase;
  const auth = new FakeSupabaseAuth();
  let creator: string;
  let otherCreator: string;
  let admin: string;
  let groq: FakeGroq;
  let clock: { now: number };
  let app: ReturnType<typeof createApp>;
  let env: Bindings;

  beforeAll(async () => {
    await auth.init();
    db = await openProject();
    const org = await createOrg(db, 'ngg');
    creator = await createMember(db, org, 'creator');
    otherCreator = await createMember(db, org, 'creator');
    admin = await createAuthUser(db, 'admin');
    await provisionProfile(db, admin, { platformAdmin: true });
    await addMember(db, org, admin, 'org_admin');
  });
  afterAll(() => db.close());

  function build(extra: Record<string, string> = {}) {
    env = {
      APP_ENV: 'development',
      APP_MODE: 'live',
      AUTH_MODE: 'supabase',
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      NGG_DATABASE_URL: 'postgres://configured-in-tests',
      AUTH_COOKIE_SECURE: 'false',
      AI_PROVIDER_ORDER: 'groq',
      GROQ_API_KEY: 'groq-test-key',
      AI_MODELS: JSON.stringify([MODEL]),
      AI_QUEUE_WAIT_MS: '0',
      ...extra,
    };
    groq = new FakeGroq();
    clock = { now: 1_800_000_000_000 };
    const coordinator = new CoordinatorCore(
      coordinatorConfig(parseAiSettings(env as Record<string, unknown>)),
      new MemoryCoordinatorStorage(),
      () => clock.now,
    );
    app = createApp({
      ...createDefaultDependencies(),
      fetch: auth.fetch,
      aiFetch: groq.fetch,
      aiCoordinator: coordinator,
      connectDatabase: () => testConnector(db),
    });
  }
  beforeEach(() => build());

  async function call(
    user: string | null,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const cookie = user ? `ngg_access=${await auth.accessToken(user)}` : '';
    return app.request(
      path,
      {
        method,
        headers: {
          Origin: ORIGIN,
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
    );
  }

  const opening = { role: 'character' as const, content: definition.character.openingMessage };
  const turnBody = { definition, history: [opening], message: 'מה שלומך? אפשר לדבר?' };
  const transcript = [opening, { role: 'learner' as const, content: 'מה לדעתך קרה?' }];

  it('rehearses on a live model, labelled as not simulated, without forwarding metadata', async () => {
    const response = await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody);
    expect(response.status).toBe(200);
    const turn = TurnResponseSchema.parse(await response.json());
    expect(turn.generation).toEqual({
      mode: 'live',
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      simulated: false,
    });
    expect(groq.calls[0]).not.toHaveProperty('metadata');
    const system =
      (groq.calls[0]?.messages as { role: string; content: string }[])[0]?.content ?? '';
    // The character prompt carries behaviour rules but never the rubric.
    expect(system).toContain(definition.behavior.rules[0]?.when ?? 'missing');
    expect(system).not.toContain(definition.evaluation.criteria[0]?.description ?? 'missing');
  });

  it('serves a duplicate turn (same idempotency key) without calling the provider again', async () => {
    const headers = { 'Idempotency-Key': 'turn-key-0001' };
    const first = TurnResponseSchema.parse(
      await (await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody, headers)).json(),
    );
    const second = TurnResponseSchema.parse(
      await (await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody, headers)).json(),
    );
    expect(second.reply).toBe(first.reply);
    expect(groq.calls).toHaveLength(1);
  });

  it('evaluates as a persisted job that the client resumes when capacity returns', async () => {
    // One request per minute: a rehearsal turn uses it, so the evaluation has to wait.
    build({
      AI_MODELS: JSON.stringify([{ ...MODEL, limits: { rpm: 1, rpd: 100, concurrency: 4 } }]),
    });
    expect((await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody)).status).toBe(200);
    const queued = await call(
      creator,
      'POST',
      '/api/studio/rehearsal/evaluation',
      { definition, transcript },
      { 'Idempotency-Key': 'eval-key-0001' },
    );
    expect(queued.status).toBe(202);
    const job = RehearsalJobSchema.parse(await queued.json());
    expect(job.status).toBe('queued');
    expect(job.retryAfterMs).toBeGreaterThan(0);

    // Someone else cannot resume it.
    const foreign = await call(
      otherCreator,
      'POST',
      `/api/studio/rehearsal/jobs/${encodeURIComponent(job.jobId)}/run`,
    );
    expect(foreign.status).toBe(404);

    clock.now += 61_000;
    const resumed = await call(
      creator,
      'POST',
      `/api/studio/rehearsal/jobs/${encodeURIComponent(job.jobId)}/run`,
    );
    expect(resumed.status).toBe(200);
    const evaluation = EvaluationResponseSchema.parse(await resumed.json());
    expect(evaluation.generation.simulated).toBe(false);
    expect(evaluation.criteria.map((c) => c.criterionId)).toEqual(criteriaIds);

    // Resuming again returns the stored result without another provider call.
    const calls = groq.calls.length;
    const again = await call(
      creator,
      'POST',
      `/api/studio/rehearsal/jobs/${encodeURIComponent(job.jobId)}/run`,
    );
    expect(EvaluationResponseSchema.parse(await again.json()).overallScore).toBe(
      evaluation.overallScore,
    );
    expect(groq.calls).toHaveLength(calls);
  });

  it('fails closed on provider rate limits with Retry-After, and on a spent studio budget', async () => {
    groq.status = 429;
    const limited = await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody);
    expect(limited.status).toBe(503);
    expect(ApiErrorSchema.parse(await limited.json()).error.code).toBe('ai_unavailable');

    build({ AI_STUDIO_DAILY_LIMIT: '1' });
    expect((await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody)).status).toBe(200);
    const spent = await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody);
    expect(ApiErrorSchema.parse(await spent.json()).error.code).toBe('capacity_exceeded');
    expect(spent.headers.get('retry-after')).not.toBeNull();
  });

  it('shows administrators configuration and observed usage, never credentials', async () => {
    await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody);
    expect((await call(creator, 'GET', '/api/admin/ai/status')).status).toBe(403);
    const response = await call(admin, 'GET', '/api/admin/ai/status');
    const text = await response.text();
    expect(text).not.toContain('groq-test-key');
    const status = AiAdminStatusSchema.parse(JSON.parse(text));
    expect(status).toMatchObject({ live: true, problem: null, coordinator: true });
    const groqStatus = status.providers.find((p) => p.id === 'groq');
    expect(groqStatus).toMatchObject({ configured: true, enabled: true, privacy: 'no-training' });
    expect(groqStatus?.models[0]?.observed?.used.minuteRequests).toBe(1);
    expect(groqStatus?.models[0]?.observed?.estimatedRemaining.minuteRequests).toBe(2);
    expect(status.providers.find((p) => p.id === 'gemini')).toMatchObject({
      configured: false,
      enabled: false,
    });
  });

  it('tests a provider connection at administrative priority', async () => {
    const response = await call(admin, 'POST', '/api/admin/ai/providers/groq/test');
    const result = ProviderTestResultSchema.parse(await response.json());
    expect(result).toMatchObject({
      ok: true,
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      simulated: false,
    });
    const notConfigured = ProviderTestResultSchema.parse(
      await (await call(admin, 'POST', '/api/admin/ai/providers/gemini/test')).json(),
    );
    expect(notConfigured.ok).toBe(false);
    expect((await call(creator, 'POST', '/api/admin/ai/providers/groq/test')).status).toBe(403);
  });

  it('pauses all live AI with the kill switch and resumes it', async () => {
    const paused = AiAdminStatusSchema.parse(
      await (await call(admin, 'POST', '/api/admin/ai/kill-switch', { enabled: true })).json(),
    );
    expect(paused.killSwitch.effective).toBe(true);
    const refused = await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody);
    expect(ApiErrorSchema.parse(await refused.json()).error.code).toBe('ai_paused');
    expect(groq.calls).toHaveLength(0);
    await call(admin, 'POST', '/api/admin/ai/kill-switch', { enabled: false });
    expect((await call(creator, 'POST', '/api/studio/rehearsal/turns', turnBody)).status).toBe(200);
    // Cross-site writes are refused.
    const crossSite = await app.request(
      '/api/admin/ai/kill-switch',
      {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          Cookie: `ngg_access=${await auth.accessToken(admin)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ enabled: true }),
      },
      env,
    );
    expect(crossSite.status).toBe(403);
  });
});

describe('administrator routes without sign-in', () => {
  it('answer only on a developer machine', async () => {
    const app = createApp();
    const local = await app.request('/api/admin/ai/status', {}, { APP_ENV: 'development' });
    expect(local.status).toBe(200);
    const status = AiAdminStatusSchema.parse(await local.json());
    expect(status).toMatchObject({ live: false, problem: 'demo_mode' });
    const preview = await app.request('/api/admin/ai/status', {}, { APP_ENV: 'preview' });
    expect(preview.status).toBe(403);
  });

  it('uses a new coordinator stub for every request (stubs are bound to their request)', async () => {
    const core = new CoordinatorCore(
      coordinatorConfig(parseAiSettings({})),
      new MemoryCoordinatorStorage(),
    );
    // Like the Workers runtime: a stub used after its request has ended throws.
    const issued: { valid: boolean }[] = [];
    const namespace = {
      getByName: () => {
        const token = { valid: true };
        issued.push(token);
        return new Proxy(core, {
          get(target, property) {
            const value: unknown = Reflect.get(target, property, target);
            if (typeof value !== 'function') return value;
            return (...args: unknown[]) => {
              if (!token.valid)
                throw new Error('Cannot perform I/O on behalf of a different request');
              return (value as (...a: unknown[]) => unknown).apply(target, args);
            };
          },
        });
      },
    };
    const app = createApp();
    const env = { APP_ENV: 'development', AI_COORDINATOR: namespace };
    for (const enabled of [true, false, true]) {
      const response = await app.request(
        '/api/admin/ai/kill-switch',
        {
          method: 'POST',
          headers: { Origin: 'http://localhost', 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled }),
        },
        env,
      );
      expect(response.status).toBe(200);
      expect(AiAdminStatusSchema.parse(await response.json()).killSwitch.runtime).toBe(enabled);
      for (const token of issued) token.valid = false;
    }
    expect(issued.length).toBeGreaterThanOrEqual(3);
  });
});
