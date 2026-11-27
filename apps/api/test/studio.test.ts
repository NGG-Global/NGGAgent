import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  SaveDraftResponseSchema,
  StudioSimulationDetailSchema,
  StudioSimulationListSchema,
  StudioSimulationRowSchema,
  TemplateListSchema,
  KnowledgeBaseListSchema,
  TurnResponseSchema,
  exportDefinition,
  parseImport,
} from '@ngg/shared';
import type { SimulationDefinition, StudioSimulationDetail } from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import { TEMPLATES } from '../src/templates';
import {
  addMember,
  createMember,
  createOrg,
  createAuthUser,
  one,
  openProject,
} from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';
import { FakeSupabaseAuth, SUPABASE_URL, testConnector } from './support/supabase';

function templateDefinition(index: number) {
  const template = TEMPLATES[index];
  if (!template) throw new Error(`no template ${index}`);
  return template.definition;
}

const ORIGIN = 'http://localhost';

describe('studio API on the database (signed-in creators)', () => {
  let db: TestDatabase;
  const auth = new FakeSupabaseAuth();
  let app: ReturnType<typeof createApp>;
  let orgA: string;
  let orgB: string;
  let creatorA: string;
  let viewerA: string;
  let creatorB: string;
  let adminAB: string;
  let outsider: string;
  const env: Bindings = {
    APP_ENV: 'development',
    AUTH_MODE: 'supabase',
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    NGG_DATABASE_URL: 'postgres://configured-in-tests',
    AUTH_COOKIE_SECURE: 'false',
  };

  beforeAll(async () => {
    await auth.init();
    db = await openProject();
    orgA = await createOrg(db, 'client-a');
    orgB = await createOrg(db, 'client-b');
    creatorA = await createMember(db, orgA, 'creator');
    viewerA = await createMember(db, orgA, 'viewer');
    creatorB = await createMember(db, orgB, 'creator');
    adminAB = await createMember(db, orgA, 'org_admin');
    await addMember(db, orgB, adminAB, 'org_admin');
    outsider = await createAuthUser(db, 'outsider');
  });
  afterAll(() => db.close());

  beforeEach(() => {
    app = createApp({
      ...createDefaultDependencies(),
      fetch: auth.fetch,
      connectDatabase: () => testConnector(db),
    });
  });

  /** A request as the given user, with their access token in the cookie, from this site. */
  async function call(
    userId: string | null,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = { Origin: ORIGIN },
  ): Promise<Response> {
    const cookie = userId ? `ngg_access=${await auth.accessToken(userId)}` : '';
    return app.request(
      path,
      {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
    );
  }
  const code = async (response: Response) => ApiErrorSchema.parse(await response.json()).error.code;

  async function createFromTemplate(userId: string, organizationId?: string) {
    const response = await call(userId, 'POST', '/api/studio/simulations', {
      ...(organizationId ? { organizationId } : {}),
      source: { kind: 'template', templateId: 'defensive-employee-feedback' },
    });
    expect(response.status).toBe(201);
    return StudioSimulationDetailSchema.parse(await response.json());
  }

  describe('create', () => {
    it('creates from a template in the creator’s organisation with the next reference', async () => {
      const first = await createFromTemplate(creatorA);
      const second = await createFromTemplate(creatorA);
      expect(first.simulation).toMatchObject({
        organizationId: orgA,
        status: 'draft',
        revision: 1,
        source: 'database',
        canEdit: true,
      });
      expect(first.definition).toEqual(templateDefinition(0));
      const n = (ref: string) => Number(ref.slice(4));
      expect(n(second.simulation.reference)).toBe(n(first.simulation.reference) + 1);
    });

    it('creates a blank simulation that can be saved while incomplete', async () => {
      const response = await call(creatorA, 'POST', '/api/studio/simulations', {
        source: { kind: 'blank', locale: 'he' },
      });
      expect(response.status).toBe(201);
      const detail = StudioSimulationDetailSchema.parse(await response.json());
      expect(detail.simulation.title).toBe('');
      expect(detail.definition.general.name).toBe('');
    });

    it('imports an exported definition (versioned JSON round trip)', async () => {
      const source = await createFromTemplate(creatorA);
      const file = JSON.stringify(exportDefinition(source.definition));
      const parsed = parseImport(file);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      const response = await call(creatorA, 'POST', '/api/studio/simulations', {
        source: { kind: 'import', definition: parsed.definition },
      });
      expect(response.status).toBe(201);
      const imported = StudioSimulationDetailSchema.parse(await response.json());
      expect(imported.definition).toEqual(source.definition);
      expect(imported.simulation.id).not.toBe(source.simulation.id);
    });

    it('rejects an invalid definition with field paths', async () => {
      const broken = structuredClone(templateDefinition(0)) as unknown as Record<
        string,
        Record<string, unknown>
      >;
      (broken.general as Record<string, unknown>).estimatedMinutes = 999;
      const response = await call(creatorA, 'POST', '/api/studio/simulations', {
        source: { kind: 'import', definition: broken },
      });
      expect(response.status).toBe(422);
      const body = ApiErrorSchema.parse(await response.json());
      expect(body.error.issues?.map((issue) => issue.path)).toContain(
        'source.definition.general.estimatedMinutes',
      );
    });

    it('requires a choice of organisation from someone who edits in several', async () => {
      const response = await call(adminAB, 'POST', '/api/studio/simulations', {
        source: { kind: 'blank', locale: 'he' },
      });
      expect(await code(response)).toBe('validation_failed');
      const inB = await createFromTemplate(adminAB, orgB);
      expect(inB.simulation.organizationId).toBe(orgB);
    });

    it('refuses viewers, other organisations, users without access and signed-out requests', async () => {
      const blank = { source: { kind: 'blank', locale: 'he' } };
      expect(await code(await call(viewerA, 'POST', '/api/studio/simulations', blank))).toBe(
        'forbidden',
      );
      expect(
        await code(
          await call(creatorB, 'POST', '/api/studio/simulations', {
            ...blank,
            organizationId: orgA,
          }),
        ),
      ).toBe('forbidden');
      expect(await code(await call(outsider, 'POST', '/api/studio/simulations', blank))).toBe(
        'no_app_access',
      );
      expect(await code(await call(null, 'POST', '/api/studio/simulations', blank))).toBe(
        'unauthenticated',
      );
    });

    it('refuses cross-site writes', async () => {
      const response = await call(
        creatorA,
        'POST',
        '/api/studio/simulations',
        { source: { kind: 'blank', locale: 'he' } },
        { Origin: 'https://evil.example' },
      );
      expect(await code(response)).toBe('forbidden');
    });
  });

  describe('edit and persistence', () => {
    let created: StudioSimulationDetail;
    beforeAll(async () => {
      created = await createFromTemplate(creatorA);
    });

    it('saves a draft, increases the revision and persists it', async () => {
      const edited: SimulationDefinition = structuredClone(created.definition);
      edited.general.name = 'שיחת משוב מעודכנת';
      edited.behavior.rules.push({
        id: 'rule-4',
        when: 'המשתתף משתמש בהומור כדי להקל',
        then: 'הדמות מחייכת ונרגעת מעט',
      });
      const response = await call(
        creatorA,
        'PUT',
        `/api/studio/simulations/${created.simulation.id}/draft`,
        { definition: edited, baseRevision: 1 },
      );
      expect(response.status).toBe(200);
      const saved = SaveDraftResponseSchema.parse(await response.json());
      expect(saved.revision).toBe(2);

      // A fresh app and connection read back exactly what was saved.
      app = createApp({
        ...createDefaultDependencies(),
        fetch: auth.fetch,
        connectDatabase: () => testConnector(db),
      });
      const reread = StudioSimulationDetailSchema.parse(
        await (
          await call(creatorA, 'GET', `/api/studio/simulations/${created.simulation.id}`)
        ).json(),
      );
      expect(reread.definition).toEqual(edited);
      expect(reread.simulation.revision).toBe(2);
      expect(reread.simulation.title).toBe('שיחת משוב מעודכנת');

      const list = StudioSimulationListSchema.parse(
        await (await call(creatorA, 'GET', '/api/studio/simulations')).json(),
      );
      expect(list.simulations.find((s) => s.id === created.simulation.id)?.title).toBe(
        'שיחת משוב מעודכנת',
      );
    });

    it('detects a concurrent edit from a stale revision', async () => {
      const response = await call(
        creatorA,
        'PUT',
        `/api/studio/simulations/${created.simulation.id}/draft`,
        { definition: created.definition, baseRevision: 1 },
      );
      expect(response.status).toBe(409);
      expect(await code(response)).toBe('conflict');
    });

    it('keeps only knowledge bases of the same organisation', async () => {
      const kbA = one(
        await db.query<{ id: string }>(
          `insert into ngg_simulation.knowledge_bases (organization_id, name) values ($1, 'KB A') returning id`,
          [orgA],
        ),
      );
      const kbB = one(
        await db.query<{ id: string }>(
          `insert into ngg_simulation.knowledge_bases (organization_id, name) values ($1, 'KB B') returning id`,
          [orgB],
        ),
      );
      const detail = StudioSimulationDetailSchema.parse(
        await (
          await call(creatorA, 'GET', `/api/studio/simulations/${created.simulation.id}`)
        ).json(),
      );
      const definition = structuredClone(detail.definition);
      definition.knowledge.character = [kbA.id, kbB.id, 'kb-feedback-policy'];
      definition.knowledge.evaluator = [kbA.id];
      const saved = SaveDraftResponseSchema.parse(
        await (
          await call(creatorA, 'PUT', `/api/studio/simulations/${created.simulation.id}/draft`, {
            definition,
            baseRevision: detail.simulation.revision,
          })
        ).json(),
      );
      expect(saved.droppedKnowledge.sort()).toEqual([kbB.id, 'kb-feedback-policy'].sort());
      const reread = StudioSimulationDetailSchema.parse(
        await (
          await call(creatorA, 'GET', `/api/studio/simulations/${created.simulation.id}`)
        ).json(),
      );
      expect(reread.definition.knowledge).toEqual({ character: [kbA.id], evaluator: [kbA.id] });

      const options = KnowledgeBaseListSchema.parse(
        await (
          await call(creatorA, 'GET', `/api/studio/knowledge-bases?organizationId=${orgA}`)
        ).json(),
      );
      expect(options.knowledgeBases.map((kb) => kb.name)).toEqual(['KB A']);
      expect(
        await code(
          await call(creatorA, 'GET', `/api/studio/knowledge-bases?organizationId=${orgB}`),
        ),
      ).toBe('forbidden');
    });

    it('lets viewers see the register row but not the hidden draft', async () => {
      const list = StudioSimulationListSchema.parse(
        await (await call(viewerA, 'GET', '/api/studio/simulations')).json(),
      );
      const row = list.simulations.find((s) => s.id === created.simulation.id);
      expect(row?.canEdit).toBe(false);
      expect(row?.clientName).toBe('');
      expect(
        await code(await call(viewerA, 'GET', `/api/studio/simulations/${created.simulation.id}`)),
      ).toBe('forbidden');
      expect(
        await code(
          await call(viewerA, 'PUT', `/api/studio/simulations/${created.simulation.id}/draft`, {
            definition: created.definition,
            baseRevision: 1,
          }),
        ),
      ).toBe('forbidden');
    });

    it('hides other organisations completely', async () => {
      const list = StudioSimulationListSchema.parse(
        await (await call(creatorB, 'GET', '/api/studio/simulations')).json(),
      );
      expect(list.simulations.some((s) => s.organizationId === orgA)).toBe(false);
      const id = created.simulation.id;
      expect(await code(await call(creatorB, 'GET', `/api/studio/simulations/${id}`))).toBe(
        'not_found',
      );
      expect(
        await code(
          await call(creatorB, 'PUT', `/api/studio/simulations/${id}/draft`, {
            definition: created.definition,
            baseRevision: 1,
          }),
        ),
      ).toBe('not_found');
      expect(
        await code(
          await call(creatorB, 'POST', `/api/studio/simulations/${id}/duplicate`, { name: 'x' }),
        ),
      ).toBe('not_found');
      expect(
        await code(await call(creatorB, 'POST', `/api/studio/simulations/${id}/archive`)),
      ).toBe('not_found');
    });
  });

  describe('duplicate and archive', () => {
    it('duplicates into the same organisation with a new reference and name', async () => {
      const source = await createFromTemplate(creatorA);
      const response = await call(
        creatorA,
        'POST',
        `/api/studio/simulations/${source.simulation.id}/duplicate`,
        { name: 'עותק לבדיקה' },
      );
      expect(response.status).toBe(201);
      const copy = StudioSimulationDetailSchema.parse(await response.json());
      expect(copy.simulation.id).not.toBe(source.simulation.id);
      expect(copy.simulation.reference).not.toBe(source.simulation.reference);
      expect(copy.simulation.organizationId).toBe(orgA);
      expect(copy.definition.general.name).toBe('עותק לבדיקה');
      expect({ ...copy.definition, general: source.definition.general }).toEqual(source.definition);
    });

    it('archives (read-only) and restores, and records both in the audit log', async () => {
      const source = await createFromTemplate(creatorA);
      const id = source.simulation.id;
      const archived = StudioSimulationRowSchema.parse(
        await (await call(creatorA, 'POST', `/api/studio/simulations/${id}/archive`)).json(),
      );
      expect(archived).toMatchObject({ status: 'archived', canEdit: false });
      expect(
        await code(
          await call(creatorA, 'PUT', `/api/studio/simulations/${id}/draft`, {
            definition: source.definition,
            baseRevision: 1,
          }),
        ),
      ).toBe('conflict');
      expect(await code(await call(viewerA, 'POST', `/api/studio/simulations/${id}/restore`))).toBe(
        'forbidden',
      );
      const restored = StudioSimulationRowSchema.parse(
        await (await call(creatorA, 'POST', `/api/studio/simulations/${id}/restore`)).json(),
      );
      expect(restored).toMatchObject({ status: 'draft', canEdit: true });

      const audit = await db.query<{ action: string; metadata: Record<string, unknown> }>(
        `select action, metadata from ngg_simulation.audit_events
          where target_type = 'simulations' and target_id = $1 order by occurred_at, action`,
        [id],
      );
      expect(audit.map((row) => row.action)).toEqual([
        'simulations.insert',
        'simulations.update',
        'simulations.update',
      ]);
      // Identifiers and status only: never the title or any content.
      expect(JSON.stringify(audit)).not.toContain(source.definition.general.name);
    });
  });

  describe('templates and rehearsal', () => {
    it('serves the templates and rehearses for signed-in creators only', async () => {
      const templates = TemplateListSchema.parse(
        await (await call(creatorA, 'GET', '/api/studio/templates')).json(),
      );
      expect(templates.templates).toHaveLength(3);
      const definition = templateDefinition(1);
      const body = {
        definition,
        history: [{ role: 'character', content: definition.character.openingMessage }],
        message: 'אני רוצה להבין מה אתה מרגיש לגבי ההחלטה?',
      };
      const turn = await call(creatorA, 'POST', '/api/studio/rehearsal/turns', body);
      expect(turn.status).toBe(200);
      expect(TurnResponseSchema.parse(await turn.json()).generation.simulated).toBe(true);
      expect(await code(await call(null, 'POST', '/api/studio/rehearsal/turns', body))).toBe(
        'unauthenticated',
      );
    });
  });

  it('is not available in demo mode, where drafts stay in the browser', async () => {
    const demo = createApp();
    const response = await demo.request(
      '/api/studio/simulations',
      {},
      { APP_ENV: 'development', CORS_ALLOWED_ORIGINS: '' },
    );
    expect(response.status).toBe(501);
  });
});
