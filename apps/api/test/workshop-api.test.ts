import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AdmissionStatusSchema,
  ApiErrorSchema,
  CapacityEstimateSchema,
  CreatedWorkshopLinkSchema,
  EvaluationJobStatusSchema,
  EvaluationProcessResultSchema,
  EvaluationResponseSchema,
  LinkPreviewSchema,
  ParticipantSessionViewSchema,
  ParticipantTurnResultSchema,
  PublishingStateSchema,
  StudioSimulationDetailSchema,
  WorkshopDashboardSchema,
  WorkshopListSchema,
  WorkshopSchema,
  WorkshopVersionListSchema,
} from '@ngg/shared';
import type { WorkshopConfig } from '@ngg/shared';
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
 * Workshop Mode end to end: PGlite with all migrations, the Worker app, fake Supabase Auth and
 * a scripted model behind the real Groq adapter. Covers admission control, the session turn
 * limit, the request budget, evaluation timing and the facilitator's controls.
 */

const ORIGIN = 'http://localhost';
const REPLY = 'אני שומעת. מה בדיוק קרה מבחינתך?';
const CRITERIA = TEMPLATES[0]?.definition.evaluation.criteria ?? [];

class ScriptedModel {
  calls = 0;
  fetch = async (_url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body)) as {
      model: string;
      messages: { role: string; content: string }[];
      response_format?: { type: string };
    };
    this.calls += 1;
    const content =
      body.response_format?.type === 'json_object'
        ? evaluatorReply(
            body.messages,
            CRITERIA.map((c) => c.id),
            4,
          )
        : `${REPLY}\n<<STATE>> {"d":{},"reveal":"","note":"","end":"none"}`;
    return new Response(
      JSON.stringify({
        model: body.model,
        choices: [{ message: { content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 400, completion_tokens: 30 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
}

describe('Workshop Mode through the API', () => {
  let db: TestDatabase;
  const auth = new FakeSupabaseAuth();
  const model = new ScriptedModel();
  let org: string;
  let creator: string;
  let viewer: string;
  let outsider: string;
  let app: ReturnType<typeof createApp>;
  let env: Bindings;
  let coordinator: CoordinatorCore;
  let versionId: string;
  let workshopId: string;
  let linkToken: string;

  beforeAll(async () => {
    await auth.init();
    db = await openProject();
    org = await createOrg(db, 'workshop-a');
    const other = await createOrg(db, 'workshop-b');
    creator = await createMember(db, org, 'creator');
    viewer = await createMember(db, org, 'viewer');
    outsider = await createMember(db, other, 'creator');
    await db.query(
      'update ngg_simulation.app_limits set max_concurrent_sessions = 100, max_concurrent_sessions_per_org = 100',
    );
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
          limits: { rpm: 60, rpd: 1000, tpm: 200_000, concurrency: 4 },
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
    init: { method?: string; body?: unknown; user?: string | null; cookie?: string } = {},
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
  const cookieOf = (response: Response, name: string) => {
    const match = new RegExp(`${name}=([^;]+)`).exec(response.headers.get('set-cookie') ?? '');
    return match ? `${name}=${match[1]}` : null;
  };

  /** A participant's browser: keeps its cookies like a real one. */
  class Browser {
    ticket: string | null = null;
    session: string | null = null;
    async join() {
      const cookie = [this.ticket, this.session].filter(Boolean).join('; ');
      const response = await request(`/api/links/${linkToken}/sessions`, {
        method: 'POST',
        body: { alias: 'משתתף' },
        ...(cookie ? { cookie } : {}),
      });
      this.ticket = cookieOf(response, 'ngg_ticket') ?? this.ticket;
      this.session = cookieOf(response, 'ngg_participant') ?? this.session;
      return response;
    }
  }
  const turn = (browser: Browser, message: string) =>
    app.request(
      '/api/session/turns',
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: browser.session ?? '',
          'Content-Type': 'application/json',
          'Idempotency-Key': `turn-${crypto.randomUUID().slice(0, 12)}`,
        },
        body: JSON.stringify({ message }),
      },
      env,
    );
  const control = (body: unknown) =>
    request(`/api/studio/workshops/${workshopId}/controls`, {
      method: 'POST',
      user: creator,
      body,
    });
  const dashboard = async () =>
    json(
      await request(`/api/studio/workshops/${workshopId}/dashboard`, { user: creator }),
      WorkshopDashboardSchema,
    );

  const config = (overrides: Partial<WorkshopConfig> = {}): WorkshopConfig => ({
    name: 'סדנת משוב בדויה',
    versionId,
    expectedParticipants: 6,
    maxSimultaneous: 2,
    expectedDurationMinutes: 15,
    maxTurns: 6,
    admissionPolicy: 'open',
    admissionRatePerMinute: 5,
    evaluationTiming: 'manual',
    startsAt: new Date(Date.now() - 60_000).toISOString(),
    endsAt: new Date(Date.now() + 3 * 3_600_000).toISOString(),
    requestBudget: 200,
    ...overrides,
  });

  it('(setup) publishes a simulation', async () => {
    const created = await json(
      await request('/api/studio/simulations', {
        method: 'POST',
        user: creator,
        body: {
          organizationId: org,
          source: { kind: 'template', templateId: 'defensive-employee-feedback' },
        },
      }),
      StudioSimulationDetailSchema,
    );
    const state = await json(
      await request(`/api/studio/simulations/${created.simulation.id}/publish`, {
        method: 'POST',
        user: creator,
        body: { revision: created.simulation.revision },
      }),
      PublishingStateSchema,
    );
    versionId = state.versions[0]?.id ?? '';
    expect(versionId).not.toBe('');
  });

  it('lists published versions and plans a workshop; only creators can, within the version limits', async () => {
    const versions = await json(
      await request('/api/studio/workshops/versions', { user: creator }),
      WorkshopVersionListSchema,
    );
    const version = versions.versions.find((v) => v.versionId === versionId);
    expect(version).toBeDefined();
    expect(
      (
        await json(
          await request('/api/studio/workshops/versions', { user: outsider }),
          WorkshopVersionListSchema,
        )
      ).versions,
    ).toHaveLength(0);

    const byViewer = await request('/api/studio/workshops', {
      method: 'POST',
      user: viewer,
      body: { organizationId: org, config: config() },
    });
    expect(byViewer.status).toBe(403);
    const tooManyTurns = await request('/api/studio/workshops', {
      method: 'POST',
      user: creator,
      body: { organizationId: org, config: config({ maxTurns: (version?.maxTurns ?? 10) + 1 }) },
    });
    expect([400, 422]).toContain(tooManyTurns.status);
    const moreSimultaneousThanParticipants = await request('/api/studio/workshops', {
      method: 'POST',
      user: creator,
      body: { organizationId: org, config: config({ maxSimultaneous: 7 }) },
    });
    expect(moreSimultaneousThanParticipants.status).toBe(422);

    const workshop = await json(
      await request('/api/studio/workshops', {
        method: 'POST',
        user: creator,
        body: { organizationId: org, config: config() },
      }),
      WorkshopSchema,
    );
    workshopId = workshop.id;
    expect(workshop).toMatchObject({ status: 'planned', maxSimultaneous: 2, maxTurns: 6 });
    const list = await json(
      await request('/api/studio/workshops', { user: viewer }),
      WorkshopListSchema,
    );
    expect(list.workshops.map((w) => w.id)).toContain(workshopId);
    expect((await request(`/api/studio/workshops/${workshopId}`, { user: outsider })).status).toBe(
      404,
    );
  });

  it('estimates capacity with configured, observed and measured figures kept apart', async () => {
    const estimate = await json(
      await request(`/api/studio/workshops/${workshopId}/estimate`, { user: creator }),
      CapacityEstimateSchema,
    );
    expect(estimate.supply.safetyFactor).toBeLessThan(1);
    expect(estimate.models).toHaveLength(1);
    expect(estimate.models[0]?.configured.rpm).toBe(60);
    expect(estimate.models[0]?.observed).not.toBeNull();
    expect(estimate.measurements.length).toBeGreaterThan(0);
    expect(estimate.warnings).toContain('single_provider');
    expect(estimate.capacity.simultaneousParticipants).toBeGreaterThanOrEqual(0);
    // Planning a draft configuration works the same way, without saving it.
    const draft = await json(
      await request('/api/studio/workshops/estimate', {
        method: 'POST',
        user: creator,
        body: {
          versionId,
          expectedParticipants: 100,
          maxSimultaneous: 100,
          expectedDurationMinutes: 15,
          maxTurns: 8,
          evaluationTiming: 'immediate',
          requestBudget: 2000,
        },
      }),
      CapacityEstimateSchema,
    );
    expect(draft.verdict).toBe('exceeds');
    expect(draft.capacity.simultaneousParticipants).toBeLessThan(100);
  });

  it('holds participants in a waiting room until the workshop opens', async () => {
    const link = await json(
      await request(`/api/studio/workshops/${workshopId}/link`, {
        method: 'POST',
        user: creator,
        body: {},
      }),
      CreatedWorkshopLinkSchema,
    );
    linkToken = link.url.split('/join/')[1] ?? '';
    expect(link.workshop.link?.status).toBe('active');
    const preview = await json(await request(`/api/links/${linkToken}`), LinkPreviewSchema);
    expect(preview.workshop?.state).toBe('not_started');

    const early = new Browser();
    const response = await early.join();
    expect(response.status).toBe(202);
    expect(AdmissionStatusSchema.parse(await response.json())).toMatchObject({
      status: 'not_started',
    });
    expect(early.ticket).toMatch(/^ngg_ticket=/);
    expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(early.session).toBeNull();
    // The participant leaves the queue; the ticket cookie is cleared.
    const left = await request(`/api/links/${linkToken}/queue`, {
      method: 'DELETE',
      cookie: early.ticket ?? '',
    });
    expect(left.status).toBe(204);
  });

  const browsers: Browser[] = [];

  it('admits up to the simultaneous limit in order of arrival; the rest wait with a position', async () => {
    const opened = await json(await control({ action: 'open' }), WorkshopSchema);
    expect(opened.status).toBe('open');
    for (let i = 0; i < 3; i += 1) browsers.push(new Browser());
    const [a, b, c] = browsers as [Browser, Browser, Browser];
    expect((await a.join()).status).toBe(201);
    expect((await b.join()).status).toBe(201);
    const waiting = await c.join();
    expect(waiting.status).toBe(202);
    expect(AdmissionStatusSchema.parse(await waiting.json())).toMatchObject({
      status: 'waiting',
      position: 1,
    });
    // Asking again keeps the same place (the ticket cookie).
    const again = await c.join();
    expect(AdmissionStatusSchema.parse(await again.json())).toMatchObject({ position: 1 });

    const view = await json(
      await request('/api/session', { cookie: a.session ?? '' }),
      ParticipantSessionViewSchema,
    );
    expect(view.maxTurns).toBe(6);

    const board = await dashboard();
    expect(board.participants).toMatchObject({ waiting: 1, active: 2, admitted: 2 });
    expect(board.admission).toMatchObject({ state: 'open', freeSlots: 0 });
    expect(board.budget.committed).toBeGreaterThan(0);
  });

  it('charges every AI request to the workshop budget and never lowers it below commitments', async () => {
    const a = browsers[0] as Browser;
    await json(await turn(a, 'מה לדעתך היה עוזר כאן?'), ParticipantTurnResultSchema);
    const board = await dashboard();
    expect(board.budget.used).toBe(1);
    // Two conversations in progress with 5 and 6 turns left, plus their feedback.
    const minimum = (board.budget.used ?? 0) + board.budget.committed;
    expect(minimum).toBeGreaterThan(11);
    const tooLow = await control({ action: 'set_budget', value: minimum - 1 });
    expect(tooLow.status).toBe(422);
    expect(ApiErrorSchema.parse(await tooLow.json()).error.issues?.[0]?.message).toBe(
      'below_committed',
    );
    const raised = await json(await control({ action: 'set_budget', value: 300 }), WorkshopSchema);
    expect(raised.requestBudget).toBe(300);
  });

  it('defers feedback until the facilitator processes it, and admits the next participant', async () => {
    const [a, , c] = browsers as [Browser, Browser, Browser];
    await json(
      await request('/api/session/end', { method: 'POST', cookie: a.session ?? '' }),
      ParticipantSessionViewSchema,
    );
    const calls = model.calls;
    const deferred = await request('/api/session/evaluation', {
      method: 'POST',
      cookie: a.session ?? '',
    });
    expect(deferred.status).toBe(202);
    expect(EvaluationJobStatusSchema.parse(await deferred.json())).toMatchObject({
      status: 'deferred',
      reason: 'facilitator',
    });
    expect(model.calls).toBe(calls);
    expect((await dashboard()).evaluations.pending).toBe(1);

    // A slot is free: the waiting participant is admitted on their next request.
    expect((await c.join()).status).toBe(201);

    const step = await json(
      await request(`/api/studio/workshops/${workshopId}/evaluations/process`, {
        method: 'POST',
        user: creator,
      }),
      EvaluationProcessResultSchema,
    );
    expect(step).toMatchObject({ processed: 1, failed: 0, pending: 0 });
    const report = await json(
      await request('/api/session/evaluation', { method: 'POST', cookie: a.session ?? '' }),
      EvaluationResponseSchema,
    );
    expect(report.overall).toBeDefined();
    const board = await dashboard();
    expect(board.evaluations).toMatchObject({ ready: 1, pending: 0 });
    expect(board.budget.used).toBe(2);
  });

  it('pauses and closes admissions without shortening conversations in progress', async () => {
    const b = browsers[1] as Browser;
    const paused = await json(await control({ action: 'pause_admissions' }), WorkshopSchema);
    expect(paused.admissionPaused).toBe(true);
    const late = new Browser();
    const pausedResponse = await late.join();
    expect(AdmissionStatusSchema.parse(await pausedResponse.json()).status).toBe('paused');

    // Lowering the simultaneous limit applies to admissions only.
    await json(await control({ action: 'set_simultaneous', value: 1 }), WorkshopSchema);
    await json(await control({ action: 'close' }), WorkshopSchema);
    const closed = await late.join();
    expect(AdmissionStatusSchema.parse(await closed.json())).toMatchObject({
      status: 'closed',
      retryAfterMs: 0,
    });
    // The participant already in conversation continues.
    await json(await turn(b, 'אפשר לחשוב על זה יחד?'), ParticipantTurnResultSchema);
    expect((await control({ action: 'open' })).status).toBe(409);
  });

  it('lets the facilitator cancel pending feedback; the participant is told it will not come', async () => {
    const b = browsers[1] as Browser;
    await json(
      await request('/api/session/end', { method: 'POST', cookie: b.session ?? '' }),
      ParticipantSessionViewSchema,
    );
    await json(await control({ action: 'cancel_evaluations' }), WorkshopSchema);
    const response = await request('/api/session/evaluation', {
      method: 'POST',
      cookie: b.session ?? '',
    });
    if (response.status !== 202) throw new Error(`${response.status} ${await response.text()}`);
    expect(EvaluationJobStatusSchema.parse(await response.json())).toMatchObject({
      status: 'deferred',
      reason: 'cancelled',
      retryAfterMs: 0,
    });
    expect((await dashboard()).evaluations).toMatchObject({ pending: 0, cancelled: 1 });
  });

  it('refuses facilitator writes from other sites, viewers and other organisations', async () => {
    const crossSite = await app.request(
      `/api/studio/workshops/${workshopId}/controls`,
      {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          Cookie: `ngg_access=${await auth.accessToken(creator)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'pause_admissions' }),
      },
      env,
    );
    expect(crossSite.status).toBe(403);
    const byViewer = await request(`/api/studio/workshops/${workshopId}/controls`, {
      method: 'POST',
      user: viewer,
      body: { action: 'resume_evaluations' },
    });
    expect(byViewer.status).toBe(404);
    expect(await errorCode(byViewer)).toBe('not_found');
    const byOutsider = await request(`/api/studio/workshops/${workshopId}/controls`, {
      method: 'POST',
      user: outsider,
      body: { action: 'resume_evaluations' },
    });
    expect(byOutsider.status).toBe(404);
  });
});
