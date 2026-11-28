import { Hono } from 'hono';
import type { HealthResponse, ProviderId } from '@ngg/shared';
import { describeProviders, effectiveProviderOrder } from '../ai/catalog';
import type { AppEnv } from '../http/types';
import { API_VERSION } from '../version';

/** Adapters that exist in this build. */
export const IMPLEMENTED_PROVIDERS: ReadonlySet<ProviderId> = new Set([
  'mock',
  'gemini',
  'groq',
  'workers-ai',
  'openrouter',
  'ollama',
]);

export const healthRoutes = new Hono<AppEnv>().get('/health', (c) => {
  const config = c.get('config');
  const body: HealthResponse = {
    status: 'ok',
    service: 'ngg-simulation-studio-api',
    version: API_VERSION,
    mode: config.mode,
    environment: config.environment,
    demoRoutesEnabled: config.demoRoutesEnabled,
    auth: config.auth.mode,
    database: config.databaseConfigured ? 'configured' : 'not_configured',
    timestamp: new Date().toISOString(),
    providerOrder: effectiveProviderOrder(config, IMPLEMENTED_PROVIDERS),
    providers: describeProviders(config, IMPLEMENTED_PROVIDERS),
  };
  return c.json(body);
});
