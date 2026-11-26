import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '../src/config';
import { API_VERSION } from '../src/version';
import pkg from '../package.json';

describe('parseConfig', () => {
  it('defaults to demo mode with only the mock provider', () => {
    const config = parseConfig({});
    expect(config.mode).toBe('demo');
    expect(config.environment).toBe('development');
    expect(config.demoRoutesEnabled).toBe(true);
    expect(config.providerOrder).toEqual(['mock']);
    expect(config.corsAllowedOrigins).toEqual([]);
  });

  it('disables demo routes in production unless explicitly enabled', () => {
    expect(parseConfig({ APP_ENV: 'production' }).demoRoutesEnabled).toBe(false);
    expect(
      parseConfig({ APP_ENV: 'production', DEMO_ROUTES_ENABLED: 'true' }).demoRoutesEnabled,
    ).toBe(true);
  });

  it('normalises CORS origins and de-duplicates provider order', () => {
    const config = parseConfig({
      CORS_ALLOWED_ORIGINS: 'http://localhost:5173/, https://studio.example.org',
      AI_PROVIDER_ORDER: 'groq, gemini, groq, mock',
    });
    expect(config.corsAllowedOrigins).toEqual([
      'http://localhost:5173',
      'https://studio.example.org',
    ]);
    expect(config.providerOrder).toEqual(['groq', 'gemini', 'mock']);
  });

  it('records credential presence without keeping values', () => {
    const config = parseConfig({ GEMINI_API_KEY: 'test-only-value', GROQ_API_KEY: '   ' });
    expect(config.credentialsPresent.gemini).toBe(true);
    expect(config.credentialsPresent.groq).toBe(false);
    expect(JSON.stringify(config)).not.toContain('test-only-value');
  });

  it('rejects invalid values and reports field names only', () => {
    expect(() => parseConfig({ APP_MODE: 'turbo' })).toThrow(ConfigError);
    expect(() => parseConfig({ AI_PROVIDER_ORDER: 'paid-provider' })).toThrow(/AI_PROVIDER_ORDER/);
    expect(() => parseConfig({ CORS_ALLOWED_ORIGINS: 'javascript:alert(1)' })).toThrow(ConfigError);
  });
});

describe('API_VERSION', () => {
  it('matches package.json', () => {
    expect(API_VERSION).toBe(pkg.version);
  });
});
