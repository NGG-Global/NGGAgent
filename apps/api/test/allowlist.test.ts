import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAiSettings } from '../src/ai/settings';

/** wrangler.jsonc with comments and trailing commas removed, as Wrangler reads it. */
function readWranglerConfig(): { env: { preview: { vars: Record<string, unknown> } } } {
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
    // OpenRouter free models: 20 RPM and 50 requests a day per account without purchased credits.
    expect(settings.providerLimits.openrouter?.rpd ?? 0).toBeLessThan(50);
    expect(settings.providerLimits.openrouter?.rpm ?? 0).toBeLessThan(20);
  });

  it('starts with no live AI: demo mode and the mock provider', () => {
    expect(vars.APP_MODE).toBe('demo');
    expect(vars.AI_PROVIDER_ORDER).toBe('mock');
    expect(settings.killSwitch).toBe(false);
    expect(settings.openRouterDataCollection).toBe('deny');
  });
});
