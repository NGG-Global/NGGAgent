import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mayReceiveParticipantText } from '../src/ai/catalog';
import { parseAiSettings } from '../src/ai/settings';
import { parseConfig } from '../src/config';
import type { Bindings } from '../src/config';

/** wrangler.jsonc with comments and trailing commas removed, as Wrangler reads it. */
function readWranglerConfig(): {
  env: Record<
    'preview' | 'production',
    { vars: Record<string, unknown>; triggers?: { crons?: string[] }; name: string }
  >;
} {
  const text = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const withoutComments = text.replace(
    /("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g,
    (_m, str: string | undefined) => str ?? '',
  );
  return JSON.parse(withoutComments.replace(/,(\s*[}\]])/g, '$1')) as never;
}

describe('the shipped model allowlist', () => {
  const vars = readWranglerConfig().env.preview.vars;
  const settings = parseAiSettings(vars);

  it('parses, and lists only free-tier providers and :free OpenRouter models', () => {
    expect(settings.models.length).toBeGreaterThan(0);
    for (const model of settings.models) {
      expect(['groq', 'gemini', 'workers-ai', 'openrouter']).toContain(model.provider);
      if (model.provider === 'openrouter') expect(model.model.endsWith(':free')).toBe(true);
      expect(model.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('keeps every configured limit below the providers’ published free limits', () => {
    for (const model of settings.models.filter((m) => m.provider === 'groq')) {
      // Groq free plan (2026-11-27): 30 RPM, 1,000 RPD, 8,000 TPM, 200,000 TPD per model.
      expect(model.limits.rpm ?? 0).toBeLessThan(30);
      expect(model.limits.rpd ?? 0).toBeLessThan(1000);
      expect(model.limits.tpm ?? 0).toBeLessThan(8000);
      expect(model.limits.tpd ?? 0).toBeLessThan(200_000);
    }
    // Gemini: the NGG project's own limits in Google AI Studio (2026-11-27), Flash-Lite 15 RPM,
    // 250K TPM, 500 RPD; ceilings are at most half.
    const flashLite = settings.models.find((m) => m.model === 'gemini-3.5-flash-lite');
    expect(flashLite?.limits.rpm ?? 99).toBeLessThanOrEqual(7);
    expect(flashLite?.limits.tpm ?? 999_999).toBeLessThanOrEqual(125_000);
    expect(flashLite?.limits.rpd ?? 9999).toBeLessThanOrEqual(250);
    // OpenRouter free models: 20 RPM and 50 requests a day per account without purchased credits.
    expect(settings.providerLimits.openrouter?.rpd ?? 0).toBeLessThan(50);
    expect(settings.providerLimits.openrouter?.rpm ?? 0).toBeLessThan(20);
  });

  it('goes live only with providers the product owner chose, each with an approved model', () => {
    // Product owner, 2026-11-27: Groq, Workers AI and Gemini; OpenRouter configured but unused.
    expect(vars.APP_MODE).toBe('live');
    const order = String(vars.AI_PROVIDER_ORDER).split(',');
    expect(order).toEqual(['groq', 'workers-ai', 'gemini']);
    for (const provider of order) {
      expect(settings.models.some((m) => m.provider === provider)).toBe(true);
    }
    // Every role-play and evaluation request has at least one model.
    expect(settings.models.some((m) => m.purposes.includes('roleplay'))).toBe(true);
    expect(settings.models.some((m) => m.purposes.includes('evaluation') && m.json)).toBe(true);
    expect(settings.killSwitch).toBe(false);
    expect(settings.openRouterDataCollection).toBe('deny');
  });

  it('turns reasoning off only for Workers AI, and gives Gemini a reasoning allowance', () => {
    for (const model of settings.models) {
      if (model.reasoning === 'off') expect(model.provider).toBe('workers-ai');
      if (model.provider === 'gemini') expect(model.reasoningTokens ?? 0).toBeGreaterThan(0);
    }
    const groqOff = JSON.stringify([
      { ...settings.models.find((m) => m.provider === 'groq'), key: undefined, reasoning: 'off' },
    ]);
    expect(() => parseAiSettings({ AI_MODELS: groqOff })).toThrow(/cannot be turned off/);
  });
});

describe('the pilot production configuration (env.production)', () => {
  const production = readWranglerConfig().env.production;
  const vars = production.vars;
  const settings = parseAiSettings(vars);

  it('parses as the Worker would, with demo routes off and secure cookies', () => {
    const config = parseConfig({
      ...(vars as Bindings),
      HYPERDRIVE: { connectionString: 'postgres://placeholder' },
    });
    expect(config.environment).toBe('production');
    expect(config.demoRoutesEnabled).toBe(false);
    expect(config.auth).toMatchObject({ mode: 'supabase', cookieSecure: true });
    expect(config.corsAllowedOrigins).toEqual([]);
    expect(production.name).not.toBe(readWranglerConfig().env.preview.name);
  });

  it('uses only providers that may receive participants\u2019 text, within their free limits', () => {
    const order = String(vars.AI_PROVIDER_ORDER).split(',');
    expect(order).toEqual(['groq', 'workers-ai']);
    for (const provider of order) expect(mayReceiveParticipantText(provider as never)).toBe(true);
    for (const model of settings.models) {
      expect(order).toContain(model.provider);
      if (model.provider === 'groq') {
        expect(model.limits.rpm ?? 0).toBeLessThan(30);
        expect(model.limits.tpd ?? 0).toBeLessThan(200_000);
      }
    }
    expect(settings.models.some((m) => m.purposes.includes('evaluation') && m.json)).toBe(true);
  });

  it('holds no secret in plain variables, and runs the daily retention job', () => {
    for (const name of Object.keys(vars)) {
      expect(name).not.toMatch(/(_API_KEY|SECRET|PASSWORD|TOKEN|DATABASE_URL)$/);
    }
    expect(String(vars.SUPABASE_PUBLISHABLE_KEY)).toMatch(/^sb_publishable_/);
    expect(production.triggers?.crons).toHaveLength(1);
  });
});
