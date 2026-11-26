import { z } from 'zod';
import { AppModeSchema, DeploymentEnvironmentSchema, ProviderIdSchema } from '@ngg/shared';
import type { AppMode, DeploymentEnvironment, ProviderId } from '@ngg/shared';

/**
 * Worker bindings. Non-secret values live in wrangler.jsonc `vars`; secrets are set with
 * `wrangler secret put` in production or apps/api/.dev.vars locally. Never log these values.
 */
export interface Bindings {
  APP_MODE?: string;
  APP_ENV?: string;
  DEMO_ROUTES_ENABLED?: string;
  CORS_ALLOWED_ORIGINS?: string;
  AI_PROVIDER_ORDER?: string;
  AI_REQUEST_TIMEOUT_MS?: string;
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  WORKERS_AI_ENABLED?: string;
  OLLAMA_BASE_URL?: string;
}

export interface AppConfig {
  mode: AppMode;
  environment: DeploymentEnvironment;
  demoRoutesEnabled: boolean;
  corsAllowedOrigins: readonly string[];
  providerOrder: readonly ProviderId[];
  aiRequestTimeoutMs: number;
  /** Which provider credentials are present. Values are deliberately not retained. */
  credentialsPresent: Readonly<Record<ProviderId, boolean>>;
}

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const listOf = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    )
    .pipe(z.array(item));

const OriginSchema = z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin);

const RawConfigSchema = z.object({
  APP_MODE: AppModeSchema.default('demo'),
  APP_ENV: DeploymentEnvironmentSchema.default('development'),
  DEMO_ROUTES_ENABLED: booleanString.optional(),
  CORS_ALLOWED_ORIGINS: listOf(OriginSchema).default([]),
  AI_PROVIDER_ORDER: listOf(ProviderIdSchema).default(['mock']),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(20000),
});

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

const present = (value: string | undefined): boolean =>
  typeof value === 'string' && value.trim().length > 0;

export function parseConfig(bindings: Bindings): AppConfig {
  const result = RawConfigSchema.safeParse(bindings);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    // Report only field names: values may be secrets.
    throw new ConfigError(`Invalid Worker configuration: ${fields.join(', ')}`);
  }
  const raw = result.data;

  return {
    mode: raw.APP_MODE,
    environment: raw.APP_ENV,
    // Demo routes default to on everywhere except production, where they must be enabled explicitly.
    demoRoutesEnabled: raw.DEMO_ROUTES_ENABLED ?? raw.APP_ENV !== 'production',
    corsAllowedOrigins: [...new Set(raw.CORS_ALLOWED_ORIGINS)],
    providerOrder: [...new Set(raw.AI_PROVIDER_ORDER)],
    aiRequestTimeoutMs: raw.AI_REQUEST_TIMEOUT_MS,
    credentialsPresent: {
      mock: true,
      gemini: present(bindings.GEMINI_API_KEY),
      groq: present(bindings.GROQ_API_KEY),
      openrouter: present(bindings.OPENROUTER_API_KEY),
      'workers-ai': bindings.WORKERS_AI_ENABLED === 'true',
      ollama: present(bindings.OLLAMA_BASE_URL),
    },
  };
}
