import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CreatedLinkSchema,
  PublishingStateSchema,
  StudioSimulationDetailSchema,
} from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import { TEMPLATES } from '../src/templates';
import { PILOT_MESSAGES, formatReport, hebrewShare, runLiveCheck } from '../pilot/live-check';
import { evaluatorReply } from './support/evaluator-output';
import { createMember, createOrg, openProject } from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';
import { FakeSupabaseAuth, SUPABASE_URL, testConnector } from './support/supabase';

/**
 * The live Hebrew check (pilot/live-check.ts) run against the real Worker app with scripted
 * providers, so its request flow and checks are proven before anyone spends live quota on it.
 */

const template = TEMPLATES[0];
if (!template) throw new Error('template missing');
const ORIGIN = 'http://localhost';

describe('live Hebrew check (scripted providers)', () => {
  let db: TestDatabase;
  const auth = new FakeSupabaseAuth();
  let app: ReturnType<typeof createApp>;
  let env: Bindings;
  let creator: string;
  let simulationId = '';
  let versionId = '';
  let reply = 'אני מבינה. מה בדיוק קרה במשימות?';
  let studio: (path: string, method?: string, body?: unknown) => Promise<Response>;

  beforeAll(async () => {
    await auth.init();
    db = await openProject();
    const org = await createOrg(db, 'live-check');
    creator = await createMember(db, org, 'creator');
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
          maxOutputTokens: 1024,
          json: true,
          limits: { rpm: 60, rpd: 1000, concurrency: 4 },
        },
      ]),
    };
    const criteria = template.definition.evaluation.criteria.map((c) => c.id);
    app = createApp({
      ...createDefaultDependencies(),
      fetch: auth.fetch,
      aiFetch: (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as {
          model: string;
          messages: { role: string; content: string }[];
          response_format?: { type: string };
        };
        let content: string;
        if (body.response_format?.type === 'json_object') {
          content = evaluatorReply(body.messages, criteria, 4);
        } else {
          content = `${reply}\n<<STATE>> {"d":{},"reveal":"","note":"","end":"none"}`;
        }
        return Promise.resolve(
          Response.json({
            model: body.model,
            choices: [{ message: { content }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 300, completion_tokens: 30 },
          }),
        );
      },
      aiCoordinator: new CoordinatorCore(
        coordinatorConfig(parseAiSettings(env as Record<string, unknown>)),
        new MemoryCoordinatorStorage(),
      ),
      connectDatabase: () => testConnector(db),
    });
    studio = async (path: string, method = 'GET', body?: unknown) =>
      app.request(
        path,
        {
          method,
          headers: {
            Origin: ORIGIN,
            Cookie: `ngg_access=${await auth.accessToken(creator)}`,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
        env,
      );
    const created = StudioSimulationDetailSchema.parse(
      await (
        await studio('/api/studio/simulations', 'POST', {
          organizationId: org,
          source: { kind: 'template', templateId: template.id },
        })
      ).json(),
    );
    simulationId = created.simulation.id;
    const state = PublishingStateSchema.parse(
      await (
        await studio(`/api/studio/simulations/${simulationId}/publish`, 'POST', {
          revision: created.simulation.revision,
        })
      ).json(),
    );
    versionId = state.versions[0]?.id ?? '';
  });
  afterAll(() => db.close());

  async function newLink(accessCode = false) {
    return CreatedLinkSchema.parse(
      await (
        await studio(`/api/studio/simulations/${simulationId}/links`, 'POST', {
          versionId,
          label: 'בדיקה',
          expiresInDays: 1,
          maxSessions: 5,
          accessCode,
        })
      ).json(),
    );
  }
  const inProcess = (input: string, init?: RequestInit) =>
    Promise.resolve(app.request(new URL(input).pathname, init, env));

  it('plays the fictional conversation, gets the feedback and finds no problems', async () => {
    const created = await newLink(true);
    const report = await runLiveCheck({
      link: created.url,
      accessCode: created.accessCode ?? undefined,
      deleteAfter: true,
      fetch: inProcess,
      sleep: () => Promise.resolve(),
    });
    expect(report.turns.map((t) => t.message)).toEqual([...PILOT_MESSAGES]);
    expect(report.turns.every((t) => t.provider === 'groq' && !t.simulated)).toBe(true);
    expect(report.feedback).toMatchObject({ status: 'ready', unverifiedQuotations: [] });
    expect(report.deleted).toBe(true);
    expect(report.problems).toEqual([]);
    const markdown = formatReport(report);
    expect(markdown).toContain('| 1 | groq openai/gpt-oss-120b');
    expect(markdown).not.toContain(created.url.split('/join/')[1] ?? '-');
  });

  it('reports replies that are mostly English, and gendered forms, for reviewers', async () => {
    reply = 'Sure, I can help. אתה צודק.';
    try {
      const report = await runLiveCheck({
        link: (await newLink()).url,
        fetch: inProcess,
        sleep: () => Promise.resolve(),
      });
      expect(report.turns[0]?.gendered).toEqual(['אתה']);
      expect(report.problems.some((p) => p.includes('% Hebrew'))).toBe(true);
    } finally {
      reply = 'אני מבינה. מה בדיוק קרה במשימות?';
    }
  });

  it('measures the Hebrew share of a reply', () => {
    expect(hebrewShare('שלום עולם')).toBe(1);
    expect(hebrewShare('hello')).toBe(0);
    expect(hebrewShare('שלום hello')).toBeCloseTo(4 / 9);
  });
});
