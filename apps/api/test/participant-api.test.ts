import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  CreatedLinkSchema,
  EvaluationJobStatusSchema,
  EvaluationResponseSchema,
  KnowledgeBaseSummarySchema,
  LinkPreviewSchema,
  ParticipantSessionViewSchema,
  ParticipantTurnResultSchema,
  PublishingStateSchema,
  SaveDraftResponseSchema,
  SessionEvaluationDetailSchema,
  SimulationResultsSchema,
  StudioSimulationDetailSchema,
  TurnStreamEventSchema,
} from '@ngg/shared';
import type { SimulationDefinition, TurnStreamEvent } from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import { TEMPLATES } from '../src/templates';
import { evaluatorReply } from './support/evaluator-output';
import { createMember, createOrg, openProject } from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';
import { FakeSupabaseAuth, SUPABASE_URL, testConnector } from './support/supabase';

/**
 * Publishing and participant sessions end to end: PGlite with all migrations, the Worker app,
 * fake Supabase Auth and a scripted model behind the real Groq adapter (JSON and streaming).
 */

const ORIGIN = 'http://localhost';
const PRIVATE = 'CHARACTER-ONLY-CANARY: דנה מטפלת בהורה חולה ולכן מאחרת.';
const RUBRIC = 'EVALUATOR-ONLY-CANARY: לבדוק אם המשתתף שאל שאלה פתוחה.';
const CHARACTER_DOC = 'רקע: דנה עובדת תשע שנים ועבדה משמרות כפולות בחודש האחרון.';
const EVALUATOR_DOC = 'תקן משוב: פותחים בשאלה פתוחה ונותנים דוגמה מוגדרת מהשבוע האחרון.';
const REPLY = 'אני שומעת. מה בדיוק קרה מבחינתך?';
const CRITERIA = TEMPLATES[0]?.definition.evaluation.criteria ?? [];

/** A model that replies in character with a state line, streams when asked, and evaluates. */
class ScriptedModel {
  requests: { messages: { role: string; content: string }[]; stream: boolean; json: boolean }[] =
    [];
  endNext = false;
  failNext = false;

  fetch = async (_url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body)) as {
      model: string;
      stream?: boolean;
      messages: { role: string; content: string }[];
      response_format?: { type: string };
    };
    const json = body.response_format?.type === 'json_object';
    this.requests.push({ messages: body.messages, stream: body.stream === true, json });
    if (this.failNext) {
      this.failNext = false;
      return new Response('{"error":{"message":"overloaded"}}', { status: 503 });
    }
    const content = json ? this.evaluation(body.messages) : this.roleplay();
    if (body.stream) {
      const encoder = new TextEncoder();
      const pieces = content.match(/[\s\S]{1,6}/g) ?? [];
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const piece of pieces) {
            const chunk = { choices: [{ delta: { content: piece } }] };
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
          }
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 400, completion_tokens: 30 } })}\n\n`,
            ),
          );
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }
    return new Response(
      JSON.stringify({
        model: body.model,
        choices: [{ message: { content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 400, completion_tokens: 30 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  private roleplay(): string {
    const end = this.endNext ? 'agreement' : 'none';
    this.endNext = false;
    return `${REPLY}\n<<STATE>> {"d":{"trust":6,"resistance":-4},"reveal":"","note":"","end":"${end}"}`;
  }

  private evaluation(messages: { role: string; content: string }[]): string {
    return evaluatorReply(
      messages,
      CRITERIA.map((criterion) => criterion.id),
      4,
    );
  }
}

describe('publishing and participant sessions through the API', () => {
  let db: TestDatabase;
  const auth = new FakeSupabaseAuth();
  const model = new ScriptedModel();
  let orgA: string;
  let orgB: string;
  let creator: string;
  let viewer: string;
  let outsider: string;
  let app: ReturnType<typeof createApp>;
  let env: Bindings;
  let simulationId: string;
  let linkToken: string;
  let coordinator: CoordinatorCore;

  beforeAll(async () => {
    await auth.init();
    db = await openProject();
    orgA = await createOrg(db, 'live-a');
    orgB = await createOrg(db, 'live-b');
    creator = await createMember(db, orgA, 'creator');
    viewer = await createMember(db, orgA, 'viewer');
    outsider = await createMember(db, orgB, 'creator');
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
      AI_QUEUE_WAIT_MS: '0',
      AI_MODELS: JSON.stringify([
        {
          provider: 'groq',
          model: 'openai/gpt-oss-120b',
          purposes: ['roleplay', 'evaluation'],
          hebrew: 'adequate',
          tier: 'standard',
          contextTokens: 131072,
          maxOutputTokens: 2048,
          json: true,
          limits: { rpm: 60, rpd: 1000, concurrency: 4 },
        },
      ]),
    };
    coordinator = new CoordinatorCore(
      coordinatorConfig(parseAiSettings(env as Record<string, unknown>)),
      new MemoryCoordinatorStorage(),
    );
    app = createApp({
      ...createDefaultDependencies(),
      fetch: auth.fetch,
      aiFetch: model.fetch,
      aiCoordinator: coordinator,
      connectDatabase: () => testConnector(db),
    });
  });
  afterAll(() => db.close());

  async function request(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      user?: string | null;
      cookie?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    const cookies = [
      ...(init.user ? [`ngg_access=${await auth.accessToken(init.user)}`] : []),
      ...(init.cookie ? [init.cookie] : []),
    ];
    return app.request(
      path,
      {
        method: init.method ?? 'GET',
        headers: {
          Origin: ORIGIN,
          ...(cookies.length > 0 ? { Cookie: cookies.join('; ') } : {}),
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...init.headers,
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      },
      env,
    );
  }
  const json = async <T>(response: Response, schema: { parse(value: unknown): T }) => {
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
    return schema.parse(await response.json());
  };
  const errorCode = async (response: Response) =>
    ApiErrorSchema.parse(await response.json()).error.code;
  /** The participant cookie set by a response, as a Cookie header value. */
  const sessionCookie = (response: Response) => {
    const header = response.headers.get('set-cookie') ?? '';
    const match = /ngg_participant=([^;]+)/.exec(header);
    if (!match) throw new Error(`no session cookie in: ${header}`);
    return `ngg_participant=${match[1]}`;
  };
  async function knowledgeBase(name: string, text: string) {
    const base = await json(
      await request('/api/knowledge/bases', {
        method: 'POST',
        user: creator,
        body: { organizationId: orgA, name },
      }),
      KnowledgeBaseSummarySchema,
    );
    const added = await request(`/api/knowledge/bases/${base.id}/documents/text`, {
      method: 'POST',
      user: creator,
      body: { title: name, text, dataClassification: 'fictional' },
    });
    expect(added.status).toBe(201);
    return base.id;
  }
  async function readEvents(response: Response): Promise<TurnStreamEvent[]> {
    const text = await response.text();
    return text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => TurnStreamEventSchema.parse(JSON.parse(line.slice(5).trim())));
  }
  async function startSession() {
    const started = await request(`/api/links/${linkToken}/sessions`, { method: 'POST', body: {} });
    expect(started.status).toBe(201);
    return {
      cookie: sessionCookie(started),
      view: ParticipantSessionViewSchema.parse(await started.json()),
    };
  }
  const turn = (cookie: string, message: string, key: string, stream = false) =>
    request('/api/session/turns', {
      method: 'POST',
      cookie,
      body: { message },
      headers: { 'Idempotency-Key': key, ...(stream ? { Accept: 'text/event-stream' } : {}) },
    });

  it('publishes a complete draft as an immutable version and creates a link', async () => {
    const created = await json(
      await request('/api/studio/simulations', {
        method: 'POST',
        user: creator,
        body: {
          organizationId: orgA,
          source: { kind: 'template', templateId: 'defensive-employee-feedback' },
        },
      }),
      StudioSimulationDetailSchema,
    );
    simulationId = created.simulation.id;
    const characterKb = await knowledgeBase('רקע לדמות', CHARACTER_DOC);
    const evaluatorKb = await knowledgeBase('תקן למעריך', EVALUATOR_DOC);
    const definition: SimulationDefinition = structuredClone(created.definition);
    definition.scenario.privateInfo = PRIVATE;
    definition.advanced.evaluatorInstructions = RUBRIC;
    definition.knowledge = { character: [characterKb], evaluator: [evaluatorKb] };
    definition.dynamics.completion.minTurnsBeforeEnd = 2;
    const saved = await json(
      await request(`/api/studio/simulations/${simulationId}/draft`, {
        method: 'PUT',
        user: creator,
        body: { definition, baseRevision: created.simulation.revision },
      }),
      SaveDraftResponseSchema,
    );

    const stale = await request(`/api/studio/simulations/${simulationId}/publish`, {
      method: 'POST',
      user: creator,
      body: { revision: saved.revision - 1 },
    });
    expect(stale.status).toBe(409);
    const byViewer = await request(`/api/studio/simulations/${simulationId}/publish`, {
      method: 'POST',
      user: viewer,
      body: { revision: saved.revision },
    });
    expect(byViewer.status).toBe(403);
    const byOutsider = await request(`/api/studio/simulations/${simulationId}/publishing`, {
      user: outsider,
    });
    expect(byOutsider.status).toBe(404);

    const before = model.requests.length;
    const state = await json(
      await request(`/api/studio/simulations/${simulationId}/publish`, {
        method: 'POST',
        user: creator,
        body: { revision: saved.revision },
      }),
      PublishingStateSchema,
    );
    expect(state.versions).toHaveLength(1);
    expect(state.versions[0]).toMatchObject({ version: 1, status: 'published', sessions: 0 });
    expect(state.draftChanged).toBe(false);
    expect(model.requests.length).toBe(before);

    const created2 = await json(
      await request(`/api/studio/simulations/${simulationId}/links`, {
        method: 'POST',
        user: creator,
        body: {
          versionId: state.versions[0]?.id,
          label: 'סדנה בדויה',
          expiresInDays: 7,
          maxSessions: 20,
        },
      }),
      CreatedLinkSchema,
    );
    expect(created2.link.status).toBe('active');
    expect(created2.url).toMatch(/^http:\/\/localhost\/join\/[A-Za-z0-9_-]{43}$/);
    linkToken = created2.url.split('/join/')[1] ?? '';
  });

  it('refuses to publish an incomplete draft', async () => {
    const blank = await json(
      await request('/api/studio/simulations', {
        method: 'POST',
        user: creator,
        body: { organizationId: orgA, source: { kind: 'blank', locale: 'he' } },
      }),
      StudioSimulationDetailSchema,
    );
    const response = await request(`/api/studio/simulations/${blank.simulation.id}/publish`, {
      method: 'POST',
      user: creator,
      body: { revision: blank.simulation.revision },
    });
    expect(response.status).toBe(422);
  });

  it('previews a link with participant-safe content only', async () => {
    const response = await request(`/api/links/${linkToken}`);
    const text = await response.clone().text();
    const preview = await json(response, LinkPreviewSchema);
    expect(preview.status).toBe('ok');
    expect(preview.existingSession).toBeNull();
    expect(text).not.toContain('CHARACTER-ONLY-CANARY');
    expect(text).not.toContain('EVALUATOR-ONLY-CANARY');
    expect(
      (
        await json(
          await request('/api/links/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'),
          LinkPreviewSchema,
        )
      ).status,
    ).toBe('not_found');
  });

  it('starts with the predefined opening message, without a model call, and sets an HttpOnly cookie', async () => {
    const before = model.requests.length;
    const started = await request(`/api/links/${linkToken}/sessions`, {
      method: 'POST',
      body: { alias: 'משתתף' },
    });
    expect(started.status).toBe(201);
    expect(started.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(started.headers.get('set-cookie')).toMatch(/Path=\/api/);
    const view = ParticipantSessionViewSchema.parse(await started.json());
    expect(view.transcript).toEqual([
      { n: 1, role: 'character', content: view.simulation.character.openingLine },
    ]);
    expect(view.status).toBe('active');
    expect(model.requests.length).toBe(before);
    const preview = await json(
      await request(`/api/links/${linkToken}`, { cookie: sessionCookie(started) }),
      LinkPreviewSchema,
    );
    expect(preview.existingSession).toEqual({ status: 'active' });
  });

  it('keeps hidden content and evaluator material out of the character call and the response', async () => {
    const { cookie } = await startSession();
    model.requests = [];
    const response = await turn(cookie, 'דנה, מה שלומך? ספרי לי על המשמרות.', 'turn-key-0001');
    const raw = await response.clone().text();
    const result = await json(response, ParticipantTurnResultSchema);
    expect(result.reply.content).toBe(REPLY);
    expect(result.learner).toMatchObject({ n: 2, role: 'learner' });
    expect(result.replayed).toBe(false);
    expect(raw).not.toContain('trust');
    expect(raw).not.toContain('<<STATE>>');

    expect(model.requests).toHaveLength(1);
    const sent = JSON.stringify(model.requests[0]?.messages);
    expect(model.requests[0]?.messages[0]?.content).toContain('CHARACTER-ONLY-CANARY');
    expect(sent).not.toContain('EVALUATOR-ONLY-CANARY');
    expect(sent).toContain('משמרות כפולות'); // character knowledge, as reference data
    expect(sent).not.toContain('תקן משוב');
    expect(model.requests[0]?.messages[0]?.content).not.toContain('ספרי לי על המשמרות');
    expect(model.requests[0]?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'דנה, מה שלומך? ספרי לי על המשמרות.',
    });
  });

  it('replays a retried request without a second model call', async () => {
    const { cookie } = await startSession();
    const first = await json(
      await turn(cookie, 'שלום', 'turn-key-0002'),
      ParticipantTurnResultSchema,
    );
    const calls = model.requests.length;
    const again = await json(
      await turn(cookie, 'שלום', 'turn-key-0002'),
      ParticipantTurnResultSchema,
    );
    expect(again.replayed).toBe(true);
    expect(again.reply).toEqual(first.reply);
    expect(model.requests.length).toBe(calls);
    const resumed = await json(
      await request('/api/session', { cookie }),
      ParticipantSessionViewSchema,
    );
    expect(resumed.transcript).toHaveLength(3);
  });

  it('streams the reply without the state line, and the stored text is authoritative', async () => {
    const { cookie } = await startSession();
    const response = await turn(cookie, 'מה קרה בשבוע האחרון?', 'turn-key-0003', true);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const events = await readEvents(response);
    const deltas = events
      .filter((e) => e.type === 'delta')
      .map((e) => (e.type === 'delta' ? e.text : ''));
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.join('').trim()).toBe(REPLY);
    expect(JSON.stringify(events)).not.toContain('STATE');
    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type === 'done') expect(done.result.reply.content).toBe(REPLY);
    expect(model.requests.at(-1)?.stream).toBe(true);
  });

  it('stores a turn whose connection dropped, and the retry returns it without a second call', async () => {
    const { cookie } = await startSession();
    const response = await turn(cookie, 'אני כאן. מה קורה?', 'turn-key-0011', true);
    const reader = response.body?.getReader();
    await reader?.read(); // the first chunk arrives, then the participant's connection drops
    await reader?.cancel();
    const calls = model.requests.length;
    let view = await json(await request('/api/session', { cookie }), ParticipantSessionViewSchema);
    for (let i = 0; i < 20 && view.transcript.length < 3; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      view = await json(await request('/api/session', { cookie }), ParticipantSessionViewSchema);
    }
    expect(view.transcript).toHaveLength(3);
    const retried = await json(
      await turn(cookie, 'אני כאן. מה קורה?', 'turn-key-0011'),
      ParticipantTurnResultSchema,
    );
    expect(retried.replayed).toBe(true);
    expect(retried.reply.content).toBe(REPLY);
    expect(model.requests.length).toBe(calls);
  });

  it('shows no character text when the model is unavailable, and keeps the transcript unchanged', async () => {
    const { cookie } = await startSession();
    model.failNext = true;
    const events = await readEvents(await turn(cookie, 'שלום?', 'turn-key-0004', true));
    expect(events.some((e) => e.type === 'delta')).toBe(false);
    expect(events.at(-1)?.type).toMatch(/waiting|error/);
    const view = await json(
      await request('/api/session', { cookie }),
      ParticipantSessionViewSchema,
    );
    expect(view.transcript).toHaveLength(1);
    // The same key can be retried once capacity returns.
    const retried = await json(
      await turn(cookie, 'שלום?', 'turn-key-0004'),
      ParticipantTurnResultSchema,
    );
    expect(retried.replayed).toBe(false);
  });

  it('ends when the character closes the conversation after the minimum turns', async () => {
    const { cookie } = await startSession();
    model.endNext = true;
    const early = await json(
      await turn(cookie, 'אז סיכמנו?', 'turn-key-0005'),
      ParticipantTurnResultSchema,
    );
    expect(early.completion).toBeNull(); // below minTurnsBeforeEnd (2): the ending is refused
    model.endNext = true;
    const closing = await json(
      await turn(cookie, 'אז נקבע פגישת מעקב?', 'turn-key-0006'),
      ParticipantTurnResultSchema,
    );
    expect(closing.completion).toEqual({ reason: 'character', outcome: 'agreement' });
    const after = await turn(cookie, 'עוד משהו', 'turn-key-0007');
    expect(after.status).toBe(409);
  });

  it('lets the participant end, gives feedback from the evaluator projection only, once', async () => {
    const { cookie } = await startSession();
    await json(
      await turn(cookie, 'מה לדעתך היה עוזר?', 'turn-key-0008'),
      ParticipantTurnResultSchema,
    );
    const early = await request('/api/session/evaluation', { method: 'POST', cookie });
    expect(early.status).toBe(409);
    const ended = await json(
      await request('/api/session/end', { method: 'POST', cookie }),
      ParticipantSessionViewSchema,
    );
    expect(ended.status).toBe('ended');
    expect(ended.completion).toEqual({ reason: 'participant', outcome: null });

    model.requests = [];
    const report = await json(
      await request('/api/session/evaluation', { method: 'POST', cookie }),
      EvaluationResponseSchema,
    );
    expect(report.criteria.length).toBeGreaterThan(0);
    const sent = JSON.stringify(model.requests[0]?.messages);
    expect(sent).toContain('EVALUATOR-ONLY-CANARY');
    expect(sent).toContain('תקן משוב');
    expect(sent).not.toContain('CHARACTER-ONLY-CANARY');
    expect(sent).not.toContain('משמרות כפולות');

    const calls = model.requests.length;
    const again = await json(
      await request('/api/session/evaluation', { method: 'POST', cookie }),
      EvaluationResponseSchema,
    );
    expect(again).toEqual(report);
    expect(model.requests.length).toBe(calls);
    const view = await json(
      await request('/api/session', { cookie }),
      ParticipantSessionViewSchema,
    );
    expect(view.evaluation.status).toBe('ready');
  });

  it('restarts with a new session and a new cookie', async () => {
    const { cookie } = await startSession();
    await json(await turn(cookie, 'שלום', 'turn-key-0009'), ParticipantTurnResultSchema);
    const restarted = await request('/api/session/restart', { method: 'POST', cookie });
    expect(restarted.status).toBe(201);
    const next = sessionCookie(restarted);
    expect(next).not.toBe(cookie);
    const view = ParticipantSessionViewSchema.parse(await restarted.json());
    expect(view.transcript).toHaveLength(1);
    const old = await json(await request('/api/session', { cookie }), ParticipantSessionViewSchema);
    expect(old.completion).toEqual({ reason: 'restarted', outcome: null });
  });

  it('refuses requests without a valid session, from other sites, and without a request key', async () => {
    expect(await errorCode(await request('/api/session'))).toBe('unauthenticated');
    const forged =
      'ngg_participant=00000000-0000-0000-0000-000000000000.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    expect((await request('/api/session', { cookie: forged })).status).toBe(401);
    const { cookie } = await startSession();
    const crossSite = await app.request(
      '/api/session/turns',
      {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          Cookie: cookie,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'turn-key-0010',
        },
        body: JSON.stringify({ message: 'שלום' }),
      },
      env,
    );
    expect(crossSite.status).toBe(403);
    const noKey = await request('/api/session/turns', {
      method: 'POST',
      cookie,
      body: { message: 'שלום' },
    });
    expect(noKey.status).toBe(422);
    // A participant cookie is not a creator session.
    expect(
      (await request(`/api/studio/simulations/${simulationId}/publishing`, { cookie })).status,
    ).toBe(401);
  });

  it('(setup) allows more concurrent sessions for the Phase 8 tests', async () => {
    // Earlier tests leave sessions active; the default per-organisation limit is small.
    await db.query(
      'update ngg_simulation.app_limits set max_concurrent_sessions = 100, max_concurrent_sessions_per_org = 100',
    );
  });

  /** A session with one exchange, ended by the participant. */
  async function finishedSession(message = 'מה לדעתך היה עוזר כאן?') {
    const { cookie, view } = await startSession();
    await json(
      await turn(cookie, message, `turn-${crypto.randomUUID().slice(0, 12)}`),
      ParticipantTurnResultSchema,
    );
    await json(
      await request('/api/session/end', { method: 'POST', cookie }),
      ParticipantSessionViewSchema,
    );
    return { cookie, view };
  }
  const sessionIdOf = (cookie: string) => cookie.split('=')[1]?.split('.')[0] ?? '';

  it('shows feedback as pending, never invented, while the AI service is paused or failing', async () => {
    const { cookie } = await finishedSession();
    await coordinator.setKillSwitch(true);
    model.requests = [];
    const paused = await request('/api/session/evaluation', { method: 'POST', cookie });
    expect(paused.status).toBe(202);
    expect(EvaluationJobStatusSchema.parse(await paused.json())).toMatchObject({
      status: 'queued',
    });
    expect(model.requests).toHaveLength(0);
    const view = await json(
      await request('/api/session', { cookie }),
      ParticipantSessionViewSchema,
    );
    expect(view.evaluation.report).toBeNull();
    await coordinator.setKillSwitch(false);

    // A provider failure is retried later (bounded), still without a report.
    model.failNext = true;
    const failed = await request('/api/session/evaluation', { method: 'POST', cookie });
    expect(failed.status).toBe(202);
    const ready = await json(
      await request('/api/session/evaluation', { method: 'POST', cookie }),
      EvaluationResponseSchema,
    );
    expect(ready.schemaVersion).toBe(2);
    expect(ready.criteria.every((c) => c.excerpts.every((e) => e.n === 2))).toBe(true);
  });

  it('gives creators the results, and lets them prepare feedback for a finished session once', async () => {
    const { cookie } = await finishedSession();
    const sessionId = sessionIdOf(cookie);
    const results = await json(
      await request(`/api/studio/simulations/${simulationId}/results`, { user: creator }),
      SimulationResultsSchema,
    );
    const row = results.sessions.find((s) => s.sessionId === sessionId);
    expect(row).toMatchObject({ status: 'ended', learnerTurns: 1, evaluation: { status: 'none' } });
    for (const user of [viewer, outsider]) {
      expect(
        (await request(`/api/studio/simulations/${simulationId}/results`, { user })).status,
      ).toBe(404);
      expect((await request(`/api/studio/sessions/${sessionId}/evaluation`, { user })).status).toBe(
        404,
      );
    }

    model.requests = [];
    const report = await json(
      await request(`/api/studio/sessions/${sessionId}/evaluation`, {
        method: 'POST',
        user: creator,
      }),
      EvaluationResponseSchema,
    );
    const calls = model.requests.length;
    expect(calls).toBeGreaterThan(0);
    // The participant's request finds the same result: one evaluation per session.
    const participantReport = await json(
      await request('/api/session/evaluation', { method: 'POST', cookie }),
      EvaluationResponseSchema,
    );
    expect(participantReport).toEqual(report);
    expect(model.requests).toHaveLength(calls);

    const { cookie: active } = await startSession();
    expect(
      (
        await request(`/api/studio/sessions/${sessionIdOf(active)}/evaluation`, {
          method: 'POST',
          user: creator,
        })
      ).status,
    ).toBe(409);
  });

  it('records a human review with its reason, refuses a stale one, and shows participants the result', async () => {
    const { cookie } = await finishedSession();
    const sessionId = sessionIdOf(cookie);
    await json(
      await request('/api/session/evaluation', { method: 'POST', cookie }),
      EvaluationResponseSchema,
    );
    const detail = await json(
      await request(`/api/studio/sessions/${sessionId}/evaluation`, { user: creator }),
      SessionEvaluationDetailSchema,
    );
    expect(detail.rubric.scale).toBe('1-5');
    expect(detail.reviews).toEqual([]);
    expect(detail.originalReport).toBeNull();
    const first = detail.report?.criteria[0];
    if (!first) throw new Error('no criteria');

    const review = (baseRevision: number, score: number, user = creator) =>
      request(`/api/studio/sessions/${sessionId}/evaluation/reviews`, {
        method: 'POST',
        user,
        body: {
          baseRevision,
          reason: 'הציטוט לא מראה הקשבה מלאה.',
          criteria: [
            { criterionId: first.criterionId, status: 'assessed', score, explanation: 'עודכן.' },
          ],
        },
      });
    expect((await review(0, 9)).status).toBe(422);
    expect((await review(0, 2, viewer)).status).toBe(404);
    const reviewed = await json(await review(0, 2), SessionEvaluationDetailSchema);
    expect(reviewed.reviews).toHaveLength(1);
    expect(reviewed.reviews[0]).toMatchObject({
      revision: 1,
      reason: 'הציטוט לא מראה הקשבה מלאה.',
    });
    expect(reviewed.reviews[0]?.changes).toContainEqual({
      criterionId: first.criterionId,
      field: 'score',
      from: first.score,
      to: 2,
    });
    expect(reviewed.originalReport?.criteria[0]?.score).toBe(first.score);
    expect(reviewed.report?.review?.revision).toBe(1);

    // Someone who still sees revision 0 cannot overwrite the review.
    const stale = await review(0, 3);
    expect(stale.status).toBe(409);
    expect(await errorCode(stale)).toBe('conflict');

    const view = await json(
      await request('/api/session', { cookie }),
      ParticipantSessionViewSchema,
    );
    expect(view.evaluation.report?.criteria[0]).toMatchObject({ score: 2, reviewed: true });
    expect(JSON.stringify(view)).not.toContain('הציטוט לא מראה הקשבה מלאה');
  });

  it('counts sessions per version and revokes links', async () => {
    const state = await json(
      await request(`/api/studio/simulations/${simulationId}/publishing`, { user: creator }),
      PublishingStateSchema,
    );
    expect(state.versions[0]?.sessions).toBeGreaterThan(0);
    const link = state.links[0];
    const revoked = await json(
      await request(`/api/studio/simulations/${simulationId}/links/${link?.id}/revoke`, {
        method: 'POST',
        user: creator,
      }),
      PublishingStateSchema,
    );
    expect(revoked.links[0]?.status).toBe('revoked');
    expect((await json(await request(`/api/links/${linkToken}`), LinkPreviewSchema)).status).toBe(
      'revoked',
    );
    expect(
      (await request(`/api/links/${linkToken}/sessions`, { method: 'POST', body: {} })).status,
    ).toBe(409);
  });
});
