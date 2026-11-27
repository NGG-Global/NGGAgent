import { z } from 'zod';
import {
  AppModeSchema,
  AuthModeSchema,
  DeploymentEnvironmentSchema,
  ProviderIdSchema,
} from '@ngg/shared';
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
  /** Workers AI binding (wrangler.jsonc `ai`). No key: calls use the account's free allocation. */
  AI?: unknown;
  /** Durable Object namespace for the AI capacity coordinator. */
  AI_COORDINATOR?: { getByName(name: string): unknown };
  OLLAMA_BASE_URL?: string;
  /** Approved model allowlist (JSON) and limits; see apps/api/src/ai/settings.ts. */
  AI_MODELS?: string;
  AI_PROVIDER_LIMITS?: string;
  AI_GLOBAL_CONCURRENCY?: string;
  AI_DAILY_REQUEST_LIMIT?: string;
  AI_STUDIO_DAILY_LIMIT?: string;
  AI_WORKSHOP_DAILY_LIMIT?: string;
  AI_KILL_SWITCH?: string;
  AI_MAX_ATTEMPTS?: string;
  AI_QUEUE_WAIT_MS?: string;
  OPENROUTER_DATA_COLLECTION?: string;
  /** demo | supabase. */
  AUTH_MODE?: string;
  /** The shared project's URL, e.g. https://<ref>.supabase.co. Not secret. */
  SUPABASE_URL?: string;
  /** Publishable key (sb_publishable_...). Low privilege; secret keys are refused. */
  SUPABASE_PUBLISHABLE_KEY?: string;
  /** Secret. Connection string for the ngg_simulation_api database role. */
  NGG_DATABASE_URL?: string;
  /** Optional Cloudflare Hyperdrive binding for the same role (preferred when configured). */
  HYPERDRIVE?: { connectionString: string };
  /** true | false. Defaults to true except in development. */
  AUTH_COOKIE_SECURE?: string;
}

export type AuthConfig =
  | { mode: 'demo' }
  | {
      mode: 'supabase';
      supabaseUrl: string;
      publishableKey: string;
      issuer: string;
      cookieSecure: boolean;
    };

export interface AppConfig {
  mode: AppMode;
  environment: DeploymentEnvironment;
  demoRoutesEnabled: boolean;
  corsAllowedOrigins: readonly string[];
  providerOrder: readonly ProviderId[];
  aiRequestTimeoutMs: number;
  /** Which provider credentials are present. Values are deliberately not retained. */
  credentialsPresent: Readonly<Record<ProviderId, boolean>>;
  auth: AuthConfig;
  /** Whether a database connection is configured. The connection string is not retained. */
  databaseConfigured: boolean;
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
  AUTH_MODE: AuthModeSchema.default('demo'),
  SUPABASE_URL: z.url({ protocol: /^https?$/ }).optional(),
  AUTH_COOKIE_SECURE: booleanString.optional(),
});

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

const present = (value: string | undefined): boolean =>
  typeof value === 'string' && value.trim().length > 0;

export function parseConfig(bindings: Bindings): AppConfig {
  // Empty values (as in a copied .dev.vars.example) mean "not set".
  const normalized = Object.fromEntries(
    Object.entries(bindings).map(([name, value]) => [
      name,
      typeof value === 'string' && value.trim() === '' ? undefined : value,
    ]),
  );
  const result = RawConfigSchema.safeParse(normalized);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    // Report only field names: values may be secrets.
    throw new ConfigError(`Invalid Worker configuration: ${fields.join(', ')}`);
  }
  const raw = result.data;
  const databaseConfigured =
    present(bindings.NGG_DATABASE_URL) || present(bindings.HYPERDRIVE?.connectionString);

  let auth: AuthConfig = { mode: 'demo' };
  if (raw.AUTH_MODE === 'supabase') {
    const rawUrl = raw.SUPABASE_URL;
    const key = bindings.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
    const missing: string[] = [];
    if (!rawUrl) missing.push('SUPABASE_URL');
    if (!key) missing.push('SUPABASE_PUBLISHABLE_KEY');
    if (!databaseConfigured) missing.push('NGG_DATABASE_URL or HYPERDRIVE');
    if (!rawUrl || missing.length > 0) {
      throw new ConfigError(`AUTH_MODE=supabase requires: ${missing.join(', ')}`);
    }
    // Project-wide privileged keys are never used by this Worker.
    if (/^sb_secret_/i.test(key) || /service_role/i.test(key)) {
      throw new ConfigError(
        'SUPABASE_PUBLISHABLE_KEY must be a publishable key; secret keys are not accepted',
      );
    }
    const url = new URL(rawUrl);
    const localhost = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    if (url.protocol !== 'https:' && !(localhost && raw.APP_ENV === 'development')) {
      throw new ConfigError('SUPABASE_URL must use https outside local development');
    }
    const supabaseUrl = url.origin;
    auth = {
      mode: 'supabase',
      supabaseUrl,
      publishableKey: key,
      issuer: `${supabaseUrl}/auth/v1`,
      cookieSecure: raw.AUTH_COOKIE_SECURE ?? raw.APP_ENV !== 'development',
    };
  }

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
      'workers-ai': bindings.AI !== undefined && bindings.AI !== null,
      ollama: present(bindings.OLLAMA_BASE_URL),
    },
    auth,
    databaseConfigured,
  };
}
