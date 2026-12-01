import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiErrorSchema } from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import { TEMPLATES } from '../src/templates';
import {
  createAuthUser,
  createMember,
  createOrg,
  openProject,
  provisionProfile,
} from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';
import { FakeSupabaseAuth, SUPABASE_URL, testConnector } from './support/supabase';

/**
 * Phase 11 security regressions (docs/SECURITY_REVIEW.md). Each test names the finding it
 * guards against.
 */

const ORIGIN = 'http://localhost';
const template = TEMPLATES[0];
if (!template) throw new Error('template missing');

describe('security regressions (Phase 11 review)', () => {
  let db: TestDatabase;
  const auth = new FakeSupabaseAuth();
  let modelCalls = 0;
  let app: ReturnType<typeof createApp>;
  let env: Bindings;
  let creator: string;
  let viewer: string;
  let noProfile: string;
  let suspended: string;

  beforeAll(async () => {
    await auth.init();
    db = await openProject();
    const org = await createOrg(db, 'security-a');
    creator = await createMember(db, org, 'creator');
    viewer = await createMember(db, org, 'viewer');
    // An account of another application in the shared project: a valid Supabase identity
    // with no NGG profile at all.
    noProfile = await createAuthUser(db, 'other-app-user');
    suspended = await createAuthUser(db, 'suspended');
    await provisionProfile(db, suspended, { status: 'suspended' });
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
    app = createApp({
      ...createDefaultDependencies(),
      fetch: auth.fetch,
      aiFetch: (_url: string, init?: RequestInit) => {
        modelCalls += 1;
        const body = JSON.parse(String(init?.body)) as { model: string };
        return Promise.resolve(
          Response.json({
            model: body.model,
            choices: [
              {
                message: {
                  content: 'שלום.\n<<STATE>> {"d":{},"reveal":"","note":"","end":"none"}',
                },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 10 },
          }),
        );
      },
      aiCoordinator: new CoordinatorCore(
        coordinatorConfig(parseAiSettings(env as Record<string, unknown>)),
        new MemoryCoordinatorStorage(),
      ),
      connectDatabase: () => testConnector(db),
    });
  });
  afterAll(() => db.close());

  const rehearse = async (user: string) =>
    app.request(
      '/api/studio/rehearsal/turns',
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: `ngg_access=${await auth.accessToken(user)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          definition: template.definition,
          history: [{ role: 'character', content: template.definition.character.openingMessage }],
          message: 'שלום',
        }),
      },
      env,
    );

  it('H1: a Supabase identity without an NGG profile cannot run live rehearsals', async () => {
    modelCalls = 0;
    const response = await rehearse(noProfile);
    expect(response.status).toBe(403);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe('no_app_access');
    expect(modelCalls).toBe(0);
  });

  it('H1: suspended profiles and viewers cannot run live rehearsals either', async () => {
    modelCalls = 0;
    expect((await rehearse(suspended)).status).toBe(403);
    expect((await rehearse(viewer)).status).toBe(403);
    expect(modelCalls).toBe(0);
    // A creator can.
    expect((await rehearse(creator)).status).toBe(200);
    expect(modelCalls).toBe(1);
  });

  it('L3: an unexpected error is logged by class and location, never by its message', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const probe = createApp(createDefaultDependencies());
    probe.get('/api/probe-error', () => {
      // A parse error quotes the text it could not parse, as V8's JSON errors do.
      throw new SyntaxError('Unexpected token, "שלום, זה טקסט של משתתפת" is not valid JSON');
    });
    const response = await probe.request('/api/probe-error', {}, {});
    expect(response.status).toBe(500);
    const logged = spy.mock.calls.map((args) => String(args[0])).join('\n');
    spy.mockRestore();
    expect(logged).toContain('unhandled_error');
    expect(logged).toContain('SyntaxError');
    expect(logged).not.toContain('משתתפת');
    expect(await response.text()).not.toContain('משתתפת');
  });
});
