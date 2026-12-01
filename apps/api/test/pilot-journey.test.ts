import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AdmissionStatusSchema,
  ApiErrorSchema,
  CreatedLinkSchema,
  CreatedWorkshopLinkSchema,
  EvaluationResponseSchema,
  KnowledgeBaseSummarySchema,
  KnowledgeDocumentSummarySchema,
  LinkPreviewSchema,
  ParticipantSessionViewSchema,
  ParticipantTurnResultSchema,
  PublishingStateSchema,
  SaveDraftResponseSchema,
  SessionResponseSchema,
  StudioSimulationDetailSchema,
  TurnResponseSchema,
  WorkshopSchema,
} from '@ngg/shared';
import type { SimulationDefinition, WorkshopConfig } from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import { TEMPLATES } from '../src/templates';
import { evaluatorReply } from './support/evaluator-output';
import { createAuthUser, openProject } from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';
import { FakeSupabaseAuth, SUPABASE_URL, cookieHeader, testConnector } from './support/supabase';

/**
 * Phase 11 functional audit: the whole pilot path in one run, through the real Worker app and
 * the real database functions, in the order a pilot uses it. Organisation set-up follows the
 * documented SQL procedure (docs/SUPABASE_INTEGRATION.md, step 8); providers are scripted.
 *
 * Gemini is configured FIRST in the provider order on purpose: creators' rehearsals of NGG's
 * fictional content may use it, but participants' text must never reach it.
 */

const ORIGIN = 'http://localhost';
const PASSWORD = 'fictional pilot password';
const HIDDEN = 'HIDDEN-PILOT-CANARY: הדמות חוששת לאבד את המשמרת הקבועה.';
const RUBRIC_ONLY = 'RUBRIC-ONLY-CANARY: מנהל טוב מסכם הסכמות בסוף השיחה.';
const KNOWLEDGE = 'נוהל משמרות: בקשה להחלפת משמרת מוגשת עד יום רביעי בצהריים.';
const template = TEMPLATES[0];
if (!template) throw new Error('template missing');

interface Captured {
  provider: 'groq' | 'gemini';
  purpose: 'roleplay' | 'evaluation';
  text: string;
}

const REPLY =
  'אני מבינה. מה בדיוק קרה במשמרות?\n<<STATE>> {"d":{},"reveal":"","note":"","end":"none"}';

describe('pilot journey: from organisation set-up to a revoked link', () => {
  let db: TestDatabase;
  const auth = new FakeSupabaseAuth();
  const calls: Captured[] = [];
  /** Every provider call of the run, never cleared; `rehearsalEnd` marks where step 7 ended. */
  const all: Captured[] = [];
  let rehearsalEnd = 0;
  let criteriaIds: string[] = [];
  let app: ReturnType<typeof createApp>;
  let env: Bindings;
  let admin: string;
  let creator: string;
  let org: string;
  let creatorCookie = '';
  let simulationId = '';
  let versionId = '';

  const modelFetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body)) as {
      model?: string;
      messages?: { role: string; content: string }[];
      response_format?: { type: string };
      contents?: { parts: { text: string }[] }[];
      systemInstruction?: { parts: { text: string }[] };
      generationConfig?: { responseMimeType?: string };
    };
    if (url.includes('generativelanguage.googleapis.com')) {
      const json = body.generationConfig?.responseMimeType === 'application/json';
      const text = JSON.stringify(body);
      calls.push({ provider: 'gemini', purpose: json ? 'evaluation' : 'roleplay', text });
      all.push({ provider: 'gemini', purpose: json ? 'evaluation' : 'roleplay', text });
      const messages = (body.contents ?? []).map((c) => ({
        role: 'user',
        content: c.parts.map((p) => p.text).join('\n'),
      }));
      const content = json ? evaluatorReply(messages, criteriaIds, 4) : REPLY;
      return Response.json({
        candidates: [{ content: { parts: [{ text: content }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 40 },
      });
    }
    const messages = body.messages ?? [];
    const json = body.response_format?.type === 'json_object';
    const captured: Captured = {
      provider: 'groq',
      purpose: json ? 'evaluation' : 'roleplay',
      text: JSON.stringify(messages),
    };
    calls.push(captured);
    all.push(captured);
    return Response.json({
      model: body.model,
      choices: [
        {
          message: { content: json ? evaluatorReply(messages, criteriaIds, 4) : REPLY },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 300, completion_tokens: 40 },
    });
  };

  beforeAll(async () => {
    await auth.init();
    db = await openProject();
    await db.query(
      'update ngg_simulation.app_limits set max_concurrent_sessions = 50, max_concurrent_sessions_per_org = 50',
    );
    const model = (provider: string, name: string, purposes: string[]) => ({
      provider,
      model: name,
      purposes,
      hebrew: 'adequate',
      tier: 'standard',
      contextTokens: 131072,
      maxOutputTokens: 1024,
      json: true,
      limits: { rpm: 60, rpd: 1000, concurrency: 4 },
    });
    env = {
      APP_ENV: 'development',
      APP_MODE: 'live',
      AUTH_MODE: 'supabase',
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      NGG_DATABASE_URL: 'postgres://configured-in-tests',
      AUTH_COOKIE_SECURE: 'false',
      AI_PROVIDER_ORDER: 'gemini,groq',
      GEMINI_API_KEY: 'gemini-test-key',
      GROQ_API_KEY: 'groq-test-key',
      AI_QUEUE_WAIT_MS: '0',
      AI_MODELS: JSON.stringify([
        model('gemini', 'gemini-test-flash-lite', ['roleplay', 'evaluation']),
        model('groq', 'openai/gpt-oss-120b', ['roleplay', 'evaluation']),
      ]),
    };
    app = createApp({
      ...createDefaultDependencies(),
      fetch: auth.fetch,
      aiFetch: modelFetch,
      aiCoordinator: new CoordinatorCore(
        coordinatorConfig(parseAiSettings(env as Record<string, unknown>)),
        new MemoryCoordinatorStorage(),
      ),
      connectDatabase: () => testConnector(db),
    });
  });
  afterAll(() => db.close());

  async function request(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      cookie?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    return app.request(
      path,
      {
        method: init.method ?? 'GET',
        headers: {
          Origin: ORIGIN,
          ...(init.cookie ? { Cookie: init.cookie } : {}),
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
  const asCreator = (path: string, init: Parameters<typeof request>[1] = {}) =>
    request(path, { ...init, cookie: creatorCookie });
  const tokenOf = (url: string) => url.split('/join/')[1] ?? '';

  /** A participant browser that keeps its cookies. */
  function participant() {
    let cookies = '';
    return async (path: string, init: Parameters<typeof request>[1] = {}) => {
      const response = await request(path, { ...init, cookie: cookies });
      cookies = cookieHeader(response, cookies);
      return response;
    };
  }

  it('1. organisation management: the documented SQL procedure provisions people', async () => {
    admin = await createAuthUser(db, 'pilot-admin');
    creator = await createAuthUser(db, 'pilot-creator');
    await db.query('select ngg_simulation.bootstrap_platform_admin($1, $2)', [admin, 'מנהלת']);
    await db.exec('begin');
    await db.query(`select set_config('ngg_simulation.actor_user_id', $1, true)`, [admin]);
    const [created] = await db.query<{ id: string }>(
      `select ngg_simulation.admin_create_organization('pilot-client', 'לקוח פיילוט בדוי') as id`,
    );
    org = created?.id ?? '';
    await db.query(`select ngg_simulation.admin_upsert_profile($1, 'יוצרת', false)`, [creator]);
    await db.query(`select ngg_simulation.admin_grant_membership($1, $2, 'creator')`, [
      org,
      creator,
    ]);
    await db.exec('commit');
    // The first administrator can be created once only.
    await expect(
      db.query('select ngg_simulation.bootstrap_platform_admin($1, $2)', [creator, 'שנייה']),
    ).rejects.toThrow(/already exists/);
    const audit = await db.query<{ action: string }>(
      `select action from ngg_simulation.audit_events where organization_id = $1 order by occurred_at`,
      [org],
    );
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([expect.stringContaining('membership')]),
    );
  });

  it('2. creator authentication: password sign-in sets HttpOnly cookies only', async () => {
    auth.users.set('pilot-creator@example.test', { id: creator, password: PASSWORD });
    const wrong = await request('/api/auth/sign-in', {
      method: 'POST',
      body: { email: 'pilot-creator@example.test', password: 'wrong' },
    });
    expect(wrong.status).toBe(401);
    const signedIn = await request('/api/auth/sign-in', {
      method: 'POST',
      body: { email: 'pilot-creator@example.test', password: PASSWORD },
    });
    expect(signedIn.status).toBe(200);
    const body = await signedIn.text();
    expect(body).not.toMatch(/access_token|refresh_token/);
    for (const line of signedIn.headers.getSetCookie()) expect(line).toMatch(/HttpOnly/);
    creatorCookie = cookieHeader(signedIn, '');
    const session = await json(await asCreator('/api/auth/session'), SessionResponseSchema);
    expect(session.memberships).toEqual([
      expect.objectContaining({ organizationId: org, role: 'creator' }),
    ]);
  });

  it('3-6. agent creation, behaviour, knowledge and rubric are saved as one draft', async () => {
    const base = await json(
      await asCreator('/api/knowledge/bases', {
        method: 'POST',
        body: { organizationId: org, name: 'נהלי משמרות' },
      }),
      KnowledgeBaseSummarySchema,
    );
    await json(
      await asCreator(`/api/knowledge/bases/${base.id}/documents/text`, {
        method: 'POST',
        body: { title: 'נוהל החלפות', text: KNOWLEDGE, dataClassification: 'fictional' },
      }),
      KnowledgeDocumentSummarySchema,
    );
    const created = await json(
      await asCreator('/api/studio/simulations', {
        method: 'POST',
        body: { organizationId: org, source: { kind: 'template', templateId: template.id } },
      }),
      StudioSimulationDetailSchema,
    );
    simulationId = created.simulation.id;
    const definition: SimulationDefinition = structuredClone(created.definition);
    definition.general.name = 'שיחת משמרות בדויה';
    definition.scenario.privateInfo = HIDDEN;
    definition.behavior.rules = [
      ...definition.behavior.rules,
      { id: 'pilot-rule', when: 'כשהמנהל מבטל את התחושות', then: 'הדמות נסגרת ועונה בקצרה' },
    ];
    definition.knowledge = { character: [base.id], evaluator: [] };
    const first = definition.evaluation.criteria[0];
    if (!first) throw new Error('template has no criteria');
    definition.evaluation.criteria = [
      { ...first, description: `${first.description} ${RUBRIC_ONLY}`.slice(0, 600) },
      ...definition.evaluation.criteria.slice(1),
    ];
    criteriaIds = definition.evaluation.criteria.map((c) => c.id);
    const saved = await json(
      await asCreator(`/api/studio/simulations/${simulationId}/draft`, {
        method: 'PUT',
        body: { definition, baseRevision: created.simulation.revision },
      }),
      SaveDraftResponseSchema,
    );
    const reloaded = await json(
      await asCreator(`/api/studio/simulations/${simulationId}`),
      StudioSimulationDetailSchema,
    );
    expect(reloaded.simulation.revision).toBe(saved.revision);
    expect(reloaded.definition.behavior.rules.map((r) => r.id)).toContain('pilot-rule');
    expect(reloaded.definition.knowledge.character).toEqual([base.id]);
  });

  it('7. draft testing: a rehearsal turn uses the knowledge and may use Gemini', async () => {
    const { definition } = await json(
      await asCreator(`/api/studio/simulations/${simulationId}`),
      StudioSimulationDetailSchema,
    );
    calls.length = 0;
    const turn = await json(
      await asCreator('/api/studio/rehearsal/turns', {
        method: 'POST',
        body: {
          definition,
          history: [{ role: 'character', content: definition.character.openingMessage }],
          message: 'מה הנוהל להחלפת משמרת?',
        },
      }),
      TurnResponseSchema,
    );
    expect(turn.reply).toContain('מה בדיוק קרה');
    expect(calls[0]).toMatchObject({ provider: 'gemini', purpose: 'roleplay' });
    expect(calls[0]?.text).toContain('עד יום רביעי בצהריים');
    // The character never receives the rubric.
    expect(calls[0]?.text).not.toContain('RUBRIC-ONLY-CANARY');
    rehearsalEnd = all.length;
  });

  it('8. publishing creates an immutable version', async () => {
    const detail = await json(
      await asCreator(`/api/studio/simulations/${simulationId}`),
      StudioSimulationDetailSchema,
    );
    const state = await json(
      await asCreator(`/api/studio/simulations/${simulationId}/publish`, {
        method: 'POST',
        body: { revision: detail.simulation.revision },
      }),
      PublishingStateSchema,
    );
    versionId = state.versions[0]?.id ?? '';
    expect(state.versions[0]).toMatchObject({ version: 1, status: 'published' });
    // Changing the draft does not change the published version.
    const changed = structuredClone(detail.definition);
    changed.general.name = 'טיוטה אחרי פרסום';
    await json(
      await asCreator(`/api/studio/simulations/${simulationId}/draft`, {
        method: 'PUT',
        body: { definition: changed, baseRevision: detail.simulation.revision },
      }),
      SaveDraftResponseSchema,
    );
    const after = await json(
      await asCreator(`/api/studio/simulations/${simulationId}/publishing`),
      PublishingStateSchema,
    );
    expect(after.draftChanged).toBe(true);
    expect(after.versions[0]?.title).toBe('שיחת משמרות בדויה');
  });

  let linkUrl = '';
  let linkId = '';
  it('9. participant access: an anonymous link shows only learner-safe data', async () => {
    const created = await json(
      await asCreator(`/api/studio/simulations/${simulationId}/links`, {
        method: 'POST',
        body: { versionId, label: 'פיילוט', expiresInDays: 7, maxSessions: 20 },
      }),
      CreatedLinkSchema,
    );
    linkUrl = created.url;
    linkId = created.link.id;
    const preview = await request(`/api/links/${tokenOf(linkUrl)}`);
    const text = await preview.text();
    expect(LinkPreviewSchema.parse(JSON.parse(text)).status).toBe('ok');
    for (const secret of ['HIDDEN-PILOT-CANARY', 'RUBRIC-ONLY-CANARY', org, simulationId]) {
      expect(text).not.toContain(secret);
    }
  });

  let participantCall: ReturnType<typeof participant>;
  it('10. conversation: participants’ messages go to Groq only, never to Gemini', async () => {
    participantCall = participant();
    const started = await participantCall(`/api/links/${tokenOf(linkUrl)}/sessions`, {
      method: 'POST',
      body: { alias: 'משתתפת בדויה' },
    });
    expect(started.status).toBe(201);
    calls.length = 0;
    for (const [i, message] of ['שלום, רציתי לדבר על המשמרות.', 'איך אפשר לעזור?'].entries()) {
      const turn = await participantCall('/api/session/turns', {
        method: 'POST',
        body: { message },
        headers: { 'Idempotency-Key': `pilot-turn-000${i}` },
      });
      const result = ParticipantTurnResultSchema.parse(await turn.json());
      expect(JSON.stringify(result)).not.toContain('<<STATE>>');
    }
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.provider === 'groq')).toBe(true);
    const view = await participantCall('/api/session');
    const viewText = await view.text();
    expect(viewText).not.toContain('HIDDEN-PILOT-CANARY');
    expect(viewText).not.toContain('"variables"');
  });

  it('11. evaluation: feedback quotes the participant, from the evaluator projection, on Groq', async () => {
    await json(
      await participantCall('/api/session/end', { method: 'POST' }),
      ParticipantSessionViewSchema,
    );
    calls.length = 0;
    const report = await json(
      await participantCall('/api/session/evaluation', { method: 'POST' }),
      EvaluationResponseSchema,
    );
    expect(report.criteria.length).toBe(criteriaIds.length);
    expect(JSON.stringify(report)).toContain('שלום, רציתי לדבר על המשמרות.');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ provider: 'groq', purpose: 'evaluation' });
    expect(calls[0]?.text).toContain('RUBRIC-ONLY-CANARY');
    expect(calls[0]?.text).not.toContain('HIDDEN-PILOT-CANARY');
  });

  it('12. workshop admission controls: a full workshop queues the next participant', async () => {
    const config: WorkshopConfig = {
      name: 'סדנת פיילוט',
      versionId,
      expectedParticipants: 4,
      maxSimultaneous: 1,
      expectedDurationMinutes: 15,
      maxTurns: 6,
      admissionPolicy: 'open',
      admissionRatePerMinute: 5,
      evaluationTiming: 'manual',
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 3 * 3_600_000).toISOString(),
      requestBudget: 100,
    };
    const workshop = await json(
      await asCreator('/api/studio/workshops', {
        method: 'POST',
        body: { organizationId: org, config },
      }),
      WorkshopSchema,
    );
    const link = await json(
      await asCreator(`/api/studio/workshops/${workshop.id}/link`, {
        method: 'POST',
        body: { accessCode: true },
      }),
      CreatedWorkshopLinkSchema,
    );
    await json(
      await asCreator(`/api/studio/workshops/${workshop.id}/controls`, {
        method: 'POST',
        body: { action: 'open' },
      }),
      WorkshopSchema,
    );
    const token = tokenOf(link.url);
    const first = participant();
    const noCode = await first(`/api/links/${token}/sessions`, { method: 'POST', body: {} });
    expect(ApiErrorSchema.parse(await noCode.json()).error.code).toBe('access_code_required');
    const admitted = await first(`/api/links/${token}/sessions`, {
      method: 'POST',
      body: { accessCode: link.accessCode },
    });
    expect(admitted.status).toBe(201);
    const second = participant();
    const waiting = await second(`/api/links/${token}/sessions`, {
      method: 'POST',
      body: { accessCode: link.accessCode },
    });
    expect(waiting.status).toBe(202);
    expect(AdmissionStatusSchema.parse(await waiting.json())).toMatchObject({
      status: 'waiting',
      position: 1,
    });
    // Closing entry stops admissions; the conversation in progress continues.
    await json(
      await asCreator(`/api/studio/workshops/${workshop.id}/controls`, {
        method: 'POST',
        body: { action: 'close' },
      }),
      WorkshopSchema,
    );
    expect((await first('/api/session')).status).toBe(200);
  });

  it('13. link revocation: a revoked link admits nobody; an existing session can finish', async () => {
    const before = participant();
    await before(`/api/links/${tokenOf(linkUrl)}/sessions`, { method: 'POST', body: {} });
    await json(
      await asCreator(`/api/studio/simulations/${simulationId}/links/${linkId}/revoke`, {
        method: 'POST',
      }),
      PublishingStateSchema,
    );
    const preview = LinkPreviewSchema.parse(
      await (await request(`/api/links/${tokenOf(linkUrl)}`)).json(),
    );
    expect(preview.status).toBe('revoked');
    const late = await participant()(`/api/links/${tokenOf(linkUrl)}/sessions`, {
      method: 'POST',
      body: {},
    });
    expect(late.status).toBe(409);
    const ended = await json(
      await before('/api/session/end', { method: 'POST' }),
      ParticipantSessionViewSchema,
    );
    expect(ended.status).toBe('ended');
  });

  it('never sent participants’ text to Gemini at any point of the journey', () => {
    // Gemini served the creator's rehearsal in step 7 only; every later call carried
    // participants' text and went to Groq.
    expect(all.slice(0, rehearsalEnd).some((c) => c.provider === 'gemini')).toBe(true);
    expect(all.length).toBeGreaterThan(rehearsalEnd);
    expect(all.slice(rehearsalEnd).filter((c) => c.provider === 'gemini')).toEqual([]);
  });
});
