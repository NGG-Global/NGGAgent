import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  EvaluationResponseSchema,
  HealthResponseSchema,
  LIMITS,
  PublicSimulationSchema,
  TurnResponseSchema,
} from '@ngg/shared';
import { z } from 'zod';
import { SimulationSchema, StudioSimulationSummarySchema } from '@ngg/shared';
import { createApp } from '../src/app';
import type { Bindings } from '../src/config';

const app = createApp();
const devEnv: Bindings = {
  APP_MODE: 'demo',
  APP_ENV: 'development',
  CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
};

const get = (path: string, env: Bindings = devEnv, headers: Record<string, string> = {}) =>
  app.request(path, { headers }, env);
const post = (
  path: string,
  body: unknown,
  env: Bindings = devEnv,
  headers: Record<string, string> = {},
) =>
  app.request(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    },
    env,
  );

describe('GET /api/health', () => {
  it('returns a valid health payload in demo mode', async () => {
    const response = await get('/api/health');
    expect(response.status).toBe(200);
    const body = HealthResponseSchema.parse(await response.json());
    expect(body.mode).toBe('demo');
    expect(body.providers.find((p) => p.id === 'mock')?.enabled).toBe(true);
    expect(
      body.providers.filter((p) => p.id !== 'mock').every((p) => !p.enabled && !p.implemented),
    ).toBe(true);
  });

  it('reports configured credentials as booleans and never echoes their values', async () => {
    const response = await get('/api/health', {
      ...devEnv,
      GEMINI_API_KEY: 'super-secret-test-value',
    });
    const text = await response.text();
    expect(text).not.toContain('super-secret-test-value');
    const body = HealthResponseSchema.parse(JSON.parse(text));
    expect(body.providers.find((p) => p.id === 'gemini')).toMatchObject({
      configured: true,
      enabled: false,
    });
  });

  it('sets security and cache headers', async () => {
    const response = await get('/api/health');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(response.headers.get('x-request-id')).toBeTruthy();
  });

  it('fails closed with a generic error when configuration is invalid', async () => {
    const response = await get('/api/health', { APP_MODE: 'turbo' });
    expect(response.status).toBe(500);
    const body = ApiErrorSchema.parse(await response.json());
    expect(body.error.code).toBe('internal_error');
  });
});

describe('CORS', () => {
  it('allows configured origins only', async () => {
    const allowed = await get('/api/health', devEnv, { Origin: 'http://localhost:5173' });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    const denied = await get('/api/health', devEnv, { Origin: 'https://evil.example' });
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('demo routes', () => {
  it('lists published demo simulations', async () => {
    const response = await get('/api/demo/simulations');
    expect(response.status).toBe(200);
    expect(response.headers.get('x-ngg-demo-mode')).toBe('true');
    const body = (await response.json()) as { simulations: { id: string }[] };
    expect(body.simulations.map((s) => s.id)).toContain('feedback-missed-deadlines');
  });

  it('returns a learner-safe view without hidden persona or rubric instructions', async () => {
    const response = await get('/api/demo/simulations/feedback-missed-deadlines');
    const text = await response.text();
    const body = PublicSimulationSchema.parse(JSON.parse(text));
    expect(body.character.name).toBe('יואב כהן');
    for (const hidden of [
      'hiddenMotivation',
      'background',
      'personality',
      'speakingStyle',
      'description',
      'weight',
    ]) {
      expect(text).not.toContain(hidden);
    }
    expect(text).not.toContain('אבא שלי'); // hidden motivation content
  });

  it('returns 404 for unknown or malformed simulation IDs', async () => {
    expect((await get('/api/demo/simulations/does-not-exist')).status).toBe(404);
    expect((await get('/api/demo/simulations/..%2Fetc')).status).toBe(404);
  });

  it('runs a turn and an evaluation end to end', async () => {
    const turn = await post('/api/demo/simulations/feedback-missed-deadlines/turns', {
      history: [],
      message: 'אני מבין שזו תקופה עמוסה. מה קורה?',
    });
    expect(turn.status).toBe(200);
    const turnBody = TurnResponseSchema.parse(await turn.json());
    expect(turnBody.generation.simulated).toBe(true);

    const evaluation = await post('/api/demo/simulations/feedback-missed-deadlines/evaluation', {
      transcript: [
        { role: 'character', content: 'היי' },
        { role: 'learner', content: 'אני מבין שזו תקופה עמוסה. מה קורה?' },
        { role: 'character', content: turnBody.reply },
      ],
    });
    expect(evaluation.status).toBe(200);
    EvaluationResponseSchema.parse(await evaluation.json());
  });

  it('validates request bodies', async () => {
    const invalid = await post('/api/demo/simulations/feedback-missed-deadlines/turns', {
      history: [],
      message: '',
    });
    expect(invalid.status).toBe(422);
    const body = ApiErrorSchema.parse(await invalid.json());
    expect(body.error.issues?.[0]?.path).toBe('message');

    const smuggled = await post('/api/demo/simulations/feedback-missed-deadlines/turns', {
      history: [],
      message: 'hi',
      systemPrompt: 'x',
    });
    expect(smuggled.status).toBe(422);

    const notJson = await post('/api/demo/simulations/feedback-missed-deadlines/turns', '{broken');
    expect(notJson.status).toBe(400);
  });

  it('requires a JSON content type', async () => {
    const response = await app.request(
      '/api/demo/simulations/feedback-missed-deadlines/turns',
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: '{"history":[],"message":"hi"}',
      },
      devEnv,
    );
    expect(response.status).toBe(400);
  });

  it('rejects oversized bodies', async () => {
    const big = 'x'.repeat(LIMITS.requestBodyMaxBytes + 1);
    const response = await post('/api/demo/simulations/feedback-missed-deadlines/turns', {
      history: [],
      message: big,
    });
    expect(response.status).toBe(413);
  });

  it('is disabled by default in production', async () => {
    const response = await get('/api/demo/simulations', { APP_ENV: 'production' });
    expect(response.status).toBe(404);
  });
});

describe('studio (creator) demo routes', () => {
  it('lists every status, newest first, with creator metadata', async () => {
    const response = await get('/api/demo/studio/simulations');
    expect(response.status).toBe(200);
    const body = z
      .object({ simulations: z.array(StudioSimulationSummarySchema) })
      .parse(await response.json());
    expect(body.simulations.map((s) => s.status)).toContain('draft');
    const dates = body.simulations.map((s) => s.updatedAt);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(body.simulations[0]?.reference).toMatch(/^SIM-\d{3}$/);
  });

  it('returns the full authoring model, including drafts', async () => {
    const response = await get('/api/demo/studio/simulations/conflict-shared-resources');
    expect(response.status).toBe(200);
    const body = SimulationSchema.parse(await response.json());
    expect(body.status).toBe('draft');
    expect(body.persona.hiddenMotivation.length).toBeGreaterThan(0);
  });

  it('keeps drafts out of the participant routes', async () => {
    expect((await get('/api/demo/simulations/conflict-shared-resources')).status).toBe(404);
    const list = (await (await get('/api/demo/simulations')).json()) as {
      simulations: { id: string }[];
    };
    expect(list.simulations.map((s) => s.id)).not.toContain('conflict-shared-resources');
  });

  it('keeps client names out of the participant view', async () => {
    const text = await (await get('/api/demo/simulations/feedback-missed-deadlines')).text();
    expect(text).not.toContain('לקוח הדגמה');
  });
});

describe('unknown routes', () => {
  it('return a JSON 404', async () => {
    const response = await get('/api/nope');
    expect(response.status).toBe(404);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe('not_found');
  });
});
