import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  CreatedLinkSchema,
  LinkPreviewSchema,
  OrganizationBrandingSchema,
  ParticipantSessionViewSchema,
  ParticipantTurnResultSchema,
  PublishingStateSchema,
  SaveDraftResponseSchema,
  StudioSimulationDetailSchema,
  contrastRatio,
} from '@ngg/shared';
import type { SimulationDefinition } from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import { TEMPLATES } from '../src/templates';
import { evaluatorReply } from './support/evaluator-output';
import { createMember, createOrg, openProject } from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';
import { FakeSupabaseAuth, SUPABASE_URL, cookieHeader, testConnector } from './support/supabase';

/**
 * Phase 10 end to end through the Worker: publishing and versions, links with access codes,
 * concurrency, restarts and sign-in, branding, unpublishing, participant self-deletion, and
 * refusals for anyone who should not see creator data.
 */

const ORIGIN = 'http://localhost';
const PRIVATE = 'CHARACTER-ONLY-CANARY: מידע פנימי של הדמות.';
const CRITERIA = TEMPLATES[0]?.definition.evaluation.criteria ?? [];
// A 1x1 transparent PNG.
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (ch) => ch.charCodeAt(0),
);

const modelFetch = async (_url: string, init?: RequestInit): Promise<Response> => {
  const body = JSON.parse(String(init?.body)) as {
    model: string;
    messages: { role: string; content: string }[];
    response_format?: { type: string };
  };
  const content =
    body.response_format?.type === 'json_object'
      ? evaluatorReply(
          body.messages,
          CRITERIA.map((c) => c.id),
          4,
        )
      : 'אני שומעת. מה בדיוק קרה?\n<<STATE>> {"d":{},"reveal":"","note":"","end":"none"}';
  return new Response(
    JSON.stringify({
      model: body.model,
      choices: [{ message: { content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 300, completion_tokens: 30 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
};

describe('publishing, secure participant access and branding through the API', () => {
  let db: TestDatabase;
  const auth = new FakeSupabaseAuth();
  let org: string;
  let admin: string;
  let creator: string;
  let viewer: string;
  let outsider: string;
  let app: ReturnType<typeof createApp>;
  let env: Bindings;
  let simulationId: string;
  let v1: string;

  beforeAll(async () => {
    await auth.init();
    db = await openProject();
    org = await createOrg(db, 'access-api-a');
    const other = await createOrg(db, 'access-api-b');
    admin = await createMember(db, org, 'org_admin');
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
          limits: { rpm: 60, rpd: 1000, concurrency: 4 },
        },
      ]),
    };
    const coordinator = new CoordinatorCore(
      coordinatorConfig(parseAiSettings(env as Record<string, unknown>)),
      new MemoryCoordinatorStorage(),
    );
    app = createApp({
      ...createDefaultDependencies(),
      fetch: auth.fetch,
      aiFetch: modelFetch,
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
      raw?: { bytes: Uint8Array; type: string };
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
          ...(init.raw ? { 'Content-Type': init.raw.type } : {}),
          ...init.headers,
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        ...(init.raw ? { body: new Uint8Array(init.raw.bytes) } : {}),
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
  const tokenOf = (url: string) => url.split('/join/')[1] ?? '';

  /** A participant browser that keeps its cookies. */
  function participant() {
    let cookies = '';
    return {
      get cookies() {
        return cookies;
      },
      async call(path: string, init: Parameters<typeof request>[1] = {}) {
        const response = await request(path, {
          ...init,
          cookie: [init.cookie, cookies].filter(Boolean).join('; '),
        });
        cookies = cookieHeader(response, cookies);
        return response;
      },
    };
  }

  async function link(body: Record<string, unknown>, version = v1) {
    return json(
      await request(`/api/studio/simulations/${simulationId}/links`, {
        method: 'POST',
        user: creator,
        body: {
          versionId: version,
          label: 'קישור בדוי',
          expiresInDays: 7,
          maxSessions: 50,
          ...body,
        },
      }),
      CreatedLinkSchema,
    );
  }

  it('(setup) publishes version 1 of a simulation with a hidden detail', async () => {
    const created = await json(
      await request('/api/studio/simulations', {
        method: 'POST',
        user: creator,
        body: { organizationId: org, source: { kind: 'template', templateId: TEMPLATES[0]?.id } },
      }),
      StudioSimulationDetailSchema,
    );
    simulationId = created.simulation.id;
    const definition: SimulationDefinition = structuredClone(created.definition);
    definition.scenario.privateInfo = PRIVATE;
    const saved = await json(
      await request(`/api/studio/simulations/${simulationId}/draft`, {
        method: 'PUT',
        user: creator,
        body: { definition, baseRevision: created.simulation.revision },
      }),
      SaveDraftResponseSchema,
    );
    const state = await json(
      await request(`/api/studio/simulations/${simulationId}/publish`, {
        method: 'POST',
        user: creator,
        body: { revision: saved.revision },
      }),
      PublishingStateSchema,
    );
    v1 = state.versions[0]?.id ?? '';
    expect(v1).not.toBe('');
  });

  it('creates an anonymous link with an access code shown once, and previews it safely', async () => {
    const created = await link({ accessCode: true, maxRestarts: 1 });
    expect(created.accessCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(created.link).toMatchObject({
      requiresCode: true,
      requireSignIn: false,
      maxRestarts: 1,
    });
    const state = await json(
      await request(`/api/studio/simulations/${simulationId}/publishing`, { user: creator }),
      PublishingStateSchema,
    );
    // The code is not readable afterwards; the register only says that there is one.
    expect(JSON.stringify(state)).not.toContain(created.accessCode);

    const response = await request(`/api/links/${tokenOf(created.url)}`);
    const text = await response.text();
    expect(text).not.toContain(PRIVATE);
    expect(text).not.toContain(org);
    const preview = LinkPreviewSchema.parse(JSON.parse(text));
    expect(preview.access).toEqual({ requiresCode: true, requiresSignIn: false, signedIn: false });
    expect(preview.privacy).toEqual({
      facilitatorsSeeConversation: true,
      facilitatorsSeeFeedback: true,
      retentionDays: 180,
    });
    expect(preview.branding.displayName).toBeNull();
  });

  it('requires the right code, refuses a wrong one, and admits without an account', async () => {
    const created = await link({ accessCode: true });
    const token = tokenOf(created.url);
    const p = participant();
    const none = await p.call(`/api/links/${token}/sessions`, { method: 'POST', body: {} });
    expect(none.status).toBe(401);
    expect(await errorCode(none)).toBe('access_code_required');
    const wrong = await p.call(`/api/links/${token}/sessions`, {
      method: 'POST',
      body: { accessCode: 'AAAAAAAA' },
    });
    expect(await errorCode(wrong)).toBe('access_code_invalid');
    // Typed in lower case with a space: still accepted.
    const code = `${created.accessCode?.slice(0, 4)} ${created.accessCode?.slice(4)}`.toLowerCase();
    const ok = await p.call(`/api/links/${token}/sessions`, {
      method: 'POST',
      body: { accessCode: code, alias: 'כינוי' },
    });
    expect(ok.status).toBe(201);
    expect(ParticipantSessionViewSchema.parse(await ok.json()).removed).toBe(false);
  });

  it('never exposes creator data to a participant cookie', async () => {
    const created = await link({});
    const p = participant();
    await p.call(`/api/links/${tokenOf(created.url)}/sessions`, { method: 'POST', body: {} });
    for (const path of [
      '/api/studio/simulations',
      `/api/studio/simulations/${simulationId}/publishing`,
      `/api/studio/simulations/${simulationId}/results`,
      `/api/studio/organizations/${org}/branding`,
      '/api/studio/workshops',
      '/api/admin/ai/status',
    ]) {
      const response = await p.call(path);
      expect([401, 403], path).toContain(response.status);
    }
    // Another organisation's creator cannot see the simulation, its links or its results.
    for (const path of [
      `/api/studio/simulations/${simulationId}/publishing`,
      `/api/studio/simulations/${simulationId}/results`,
    ]) {
      expect((await request(path, { user: outsider })).status, path).toBe(404);
    }
    expect(
      (
        await request(`/api/studio/simulations/${simulationId}/links`, {
          method: 'POST',
          user: outsider,
          body: { versionId: v1, label: 'x', expiresInDays: 7, maxSessions: 5 },
        })
      ).status,
    ).toBe(404);
    const view = await p.call('/api/session');
    const text = await view.text();
    expect(text).not.toContain(PRIVATE);
    expect(text).not.toContain('evaluatorInstructions');
  });

  it('admits concurrent participants only up to the link limit', async () => {
    const created = await link({ maxConcurrent: 2 });
    const token = tokenOf(created.url);
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        participant().call(`/api/links/${token}/sessions`, { method: 'POST', body: {} }),
      ),
    );
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(2);
    for (const r of responses.filter((x) => x.status !== 201)) {
      expect(await errorCode(r)).toBe('link_full');
    }
  });

  it("allows restarts only within the link's allowance", async () => {
    const created = await link({ maxRestarts: 1 });
    const p = participant();
    await p.call(`/api/links/${tokenOf(created.url)}/sessions`, { method: 'POST', body: {} });
    const first = await p.call('/api/session/restart', { method: 'POST' });
    expect(first.status).toBe(201);
    expect(ParticipantSessionViewSchema.parse(await first.json()).canRestart).toBe(false);
    expect((await p.call('/api/session/restart', { method: 'POST' })).status).toBe(409);
  });

  it('requires sign-in where configured, for members of the organisation only', async () => {
    const created = await link({ requireSignIn: true });
    const token = tokenOf(created.url);
    const anonymous = await request(`/api/links/${token}/sessions`, { method: 'POST', body: {} });
    expect(await errorCode(anonymous)).toBe('sign_in_required');
    const preview = LinkPreviewSchema.parse(
      await (await request(`/api/links/${token}`, { user: viewer })).json(),
    );
    expect(preview.access).toMatchObject({ requiresSignIn: true, signedIn: true });
    const stranger = await request(`/api/links/${token}/sessions`, {
      method: 'POST',
      body: {},
      user: outsider,
    });
    expect(await errorCode(stranger)).toBe('not_member');
    const member = await request(`/api/links/${token}/sessions`, {
      method: 'POST',
      body: {},
      user: viewer,
    });
    expect(member.status).toBe(201);
  });

  it('refuses revoked and expired links', async () => {
    const revoked = await link({});
    await json(
      await request(`/api/studio/simulations/${simulationId}/links/${revoked.link.id}/revoke`, {
        method: 'POST',
        user: creator,
      }),
      PublishingStateSchema,
    );
    expect(
      LinkPreviewSchema.parse(await (await request(`/api/links/${tokenOf(revoked.url)}`)).json())
        .status,
    ).toBe('revoked');
    expect(
      (await request(`/api/links/${tokenOf(revoked.url)}/sessions`, { method: 'POST', body: {} }))
        .status,
    ).toBe(409);

    const expired = await link({});
    await db.query(
      `update ngg_simulation.participant_links
          set created_at = now() - interval '8 days', expires_at = now() - interval '1 minute' where id = $1`,
      [expired.link.id],
    );
    expect(
      LinkPreviewSchema.parse(await (await request(`/api/links/${tokenOf(expired.url)}`)).json())
        .status,
    ).toBe('expired');
    expect(
      (await request(`/api/links/${tokenOf(expired.url)}/sessions`, { method: 'POST', body: {} }))
        .status,
    ).toBe(409);
    // A token that was never issued looks the same as a missing one.
    expect(
      LinkPreviewSchema.parse(await (await request(`/api/links/${'A'.repeat(43)}`)).json()).status,
    ).toBe('not_found');
  });

  it('lets administrators brand the organisation; participants see it, others cannot edit it', async () => {
    const body = {
      displayName: 'לקוח בדוי',
      primaryColor: '#F5A3C7',
      welcomeMessage: 'ברוכים הבאים לתרגול.',
      completionMessage: 'תודה שתרגלתם איתנו.',
      transcriptRetentionDays: 30,
    };
    const byCreator = await request(`/api/studio/organizations/${org}/branding`, {
      method: 'PUT',
      user: creator,
      body,
    });
    expect(byCreator.status).toBe(403);
    const tooLong = await request(`/api/studio/organizations/${org}/branding`, {
      method: 'PUT',
      user: admin,
      body: { ...body, transcriptRetentionDays: 400 },
    });
    expect(tooLong.status).toBe(422);
    const saved = await json(
      await request(`/api/studio/organizations/${org}/branding`, {
        method: 'PUT',
        user: admin,
        body,
      }),
      OrganizationBrandingSchema,
    );
    expect(saved).toMatchObject({ primaryColor: '#f5a3c7', canEdit: true });
    const svg = await request(`/api/studio/organizations/${org}/branding/logo`, {
      method: 'PUT',
      user: admin,
      raw: { bytes: new TextEncoder().encode('<svg onload="alert(1)"/>'), type: 'image/png' },
    });
    expect(svg.status).toBe(415);
    await json(
      await request(`/api/studio/organizations/${org}/branding/logo`, {
        method: 'PUT',
        user: admin,
        raw: { bytes: PNG, type: 'image/png' },
      }),
      OrganizationBrandingSchema,
    );
    expect(
      (await request(`/api/studio/organizations/${org}/branding`, { user: outsider })).status,
    ).toBe(404);

    const created = await link({});
    const preview = LinkPreviewSchema.parse(
      await (await request(`/api/links/${tokenOf(created.url)}`)).json(),
    );
    expect(preview.branding).toMatchObject({
      displayName: 'לקוח בדוי',
      welcomeMessage: 'ברוכים הבאים לתרגול.',
    });
    // A light brand colour is darkened for text and buttons (at least 4.5:1 on white).
    expect(
      contrastRatio(preview.branding.accentColor ?? '#ffffff', '#ffffff'),
    ).toBeGreaterThanOrEqual(4.5);
    expect(preview.privacy?.retentionDays).toBe(30);
    const logo = await request(preview.branding.logoUrl ?? '');
    expect(logo.status).toBe(200);
    expect(logo.headers.get('content-type')).toBe('image/png');
    expect(logo.headers.get('x-content-type-options')).toBe('nosniff');

    const p = participant();
    const started = await p.call(`/api/links/${tokenOf(created.url)}/sessions`, {
      method: 'POST',
      body: {},
    });
    const view = ParticipantSessionViewSchema.parse(await started.json());
    expect(view.branding.completionMessage).toBe('תודה שתרגלתם איתנו.');
  });

  it('publishes a new version without changing sessions or links of the earlier one', async () => {
    const earlier = await link({});
    const p = participant();
    await p.call(`/api/links/${tokenOf(earlier.url)}/sessions`, { method: 'POST', body: {} });
    const detail = await json(
      await request(`/api/studio/simulations/${simulationId}`, { user: creator }),
      StudioSimulationDetailSchema,
    );
    const definition: SimulationDefinition = structuredClone(detail.definition);
    definition.general.name = 'גרסה שנייה';
    const saved = await json(
      await request(`/api/studio/simulations/${simulationId}/draft`, {
        method: 'PUT',
        user: creator,
        body: { definition, baseRevision: detail.simulation.revision },
      }),
      SaveDraftResponseSchema,
    );
    const state = await json(
      await request(`/api/studio/simulations/${simulationId}/publish`, {
        method: 'POST',
        user: creator,
        body: { revision: saved.revision },
      }),
      PublishingStateSchema,
    );
    const v2 = state.versions.find((v) => v.version === 2);
    expect(v2).toBeDefined();
    const [session] = await db.query<{ version_id: string }>(
      `select s.version_id from ngg_simulation.simulation_sessions s
         join ngg_simulation.participant_links l on l.id = s.link_id where l.id = $1`,
      [earlier.link.id],
    );
    expect(session?.version_id).toBe(v1);
    expect(state.links.find((l) => l.id === earlier.link.id)).toMatchObject({
      versionId: v1,
      status: 'active',
    });
    const turn = await p.call('/api/session/turns', {
      method: 'POST',
      body: { message: 'מה שלומך?' },
      headers: { 'Idempotency-Key': 'access-version-1' },
    });
    expect(ParticipantTurnResultSchema.parse(await turn.json()).learnerTurns).toBe(1);
  });

  it('unpublishes: links stop admitting, a started session can still end', async () => {
    const created = await link({});
    const p = participant();
    await p.call(`/api/links/${tokenOf(created.url)}/sessions`, { method: 'POST', body: {} });
    const byViewer = await request(`/api/studio/simulations/${simulationId}/unpublish`, {
      method: 'POST',
      user: viewer,
    });
    expect(byViewer.status).toBe(403);
    const state = await json(
      await request(`/api/studio/simulations/${simulationId}/unpublish`, {
        method: 'POST',
        user: creator,
      }),
      PublishingStateSchema,
    );
    expect(state.versions.every((v) => v.status === 'retired')).toBe(true);
    expect(state.links.find((l) => l.id === created.link.id)?.status).toBe('unavailable');
    expect(
      LinkPreviewSchema.parse(await (await request(`/api/links/${tokenOf(created.url)}`)).json())
        .status,
    ).toBe('unavailable');
    const ended = await p.call('/api/session/end', { method: 'POST' });
    expect(ParticipantSessionViewSchema.parse(await ended.json()).status).toBe('ended');
  });

  it('lets a participant delete their conversation and feedback', async () => {
    // Publish again (version 3) after the unpublish above.
    const detail = await json(
      await request(`/api/studio/simulations/${simulationId}`, { user: creator }),
      StudioSimulationDetailSchema,
    );
    const state = await json(
      await request(`/api/studio/simulations/${simulationId}/publish`, {
        method: 'POST',
        user: creator,
        body: { revision: detail.simulation.revision },
      }),
      PublishingStateSchema,
    );
    const v3 = state.versions.find((v) => v.status === 'published')?.id ?? '';
    const created = await link({}, v3);
    const p = participant();
    await p.call(`/api/links/${tokenOf(created.url)}/sessions`, { method: 'POST', body: {} });
    const sessionCookie = p.cookies;
    await p.call('/api/session/turns', {
      method: 'POST',
      body: { message: 'שלום' },
      headers: { 'Idempotency-Key': 'access-delete-1' },
    });
    const crossSite = await app.request(
      '/api/session',
      { method: 'DELETE', headers: { Origin: 'https://evil.example', Cookie: sessionCookie } },
      env,
    );
    expect(crossSite.status).toBe(403);
    const deleted = await p.call('/api/session', { method: 'DELETE' });
    expect(deleted.status).toBe(204);
    expect(deleted.headers.get('set-cookie')).toMatch(/ngg_participant=;/);
    // The old cookie still identifies the session, which is now empty.
    const view = ParticipantSessionViewSchema.parse(
      await (await request('/api/session', { cookie: sessionCookie })).json(),
    );
    expect(view).toMatchObject({ removed: true, transcript: [], canRestart: false });
  });
});
