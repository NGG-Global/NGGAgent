import { z } from 'zod';
import { AiPurposeSchema, ProviderIdSchema } from '@ngg/shared';
import type { AiPurpose, ProviderId } from '@ngg/shared';
import type { CoordinatorConfig, Limits } from './coordinator/core';

/**
 * AI gateway settings from the Worker environment (non-secret `vars`).
 *
 * Model IDs are not hardcoded: the administrator-approved allowlist is `AI_MODELS`, a JSON array
 * kept in wrangler.jsonc and reviewed like code. Each entry names a model, what it may be used
 * for, its Hebrew rating from the project's own benchmark, its tier, and the quota NGG configures
 * for it. Quotas are set below the provider's published free limits and must be checked against
 * the account's own console: published limits do not guarantee an account's limits.
 */

const count = z.number().int().min(1).max(10_000_000);

export const LimitsSchema = z.strictObject({
  rpm: count.optional(),
  rpd: count.optional(),
  tpm: count.optional(),
  tpd: count.optional(),
  concurrency: z.number().int().min(1).max(1000).optional(),
});

export const ModelProfileSchema = z.strictObject({
  provider: ProviderIdSchema.exclude(['mock']),
  /** The provider's model identifier, verified against its model list when approved. */
  model: z.string().min(1).max(200),
  label: z.string().min(1).max(80).optional(),
  purposes: z.array(AiPurposeSchema).min(1),
  /** From the Hebrew benchmark: strong, adequate, or limited (never used for Hebrew). */
  hebrew: z.enum(['strong', 'adequate', 'limited']),
  /** Quality tier. A conversation never silently changes tier. */
  tier: z.enum(['standard', 'advanced']),
  contextTokens: z.number().int().min(1024).max(10_000_000),
  maxOutputTokens: z.number().int().min(64).max(65_536),
  /** Whether structured JSON output is supported by this model on this provider. */
  json: z.boolean(),
  limits: LimitsSchema,
  /**
   * Reasoning effort for thinking models (Gemini thinkingLevel, Groq reasoning_effort). `off` is
   * accepted only for Workers AI models that document `chat_template_kwargs.enable_thinking`.
   */
  reasoning: z.enum(['off', 'low', 'medium', 'high']).optional(),
  /**
   * Extra output tokens for models whose output limit also counts their hidden reasoning (Gemini 3
   * cannot turn it off), so the visible reply is not cut short. Counted against NGG's limits.
   */
  reasoningTokens: z.number().int().min(0).max(8192).optional(),
  license: z.string().max(160).optional(),
  /** When the entry was last checked against official documentation (YYYY-MM-DD). */
  verifiedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type ModelProfile = z.infer<typeof ModelProfileSchema> & { key: string };

const jsonArray = <T extends z.ZodType>(item: T) =>
  z
    .string()
    .transform((text, ctx) => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'not valid JSON' });
        return z.NEVER;
      }
    })
    .pipe(z.array(item));

const jsonRecord = <T extends z.ZodType>(item: T) =>
  z
    .string()
    .transform((text, ctx) => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'not valid JSON' });
        return z.NEVER;
      }
    })
    .pipe(z.partialRecord(ProviderIdSchema, item));

const flag = z.enum(['true', 'false']).transform((value) => value === 'true');
const int = (min: number, max: number, fallback: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

const AiEnvSchema = z.object({
  AI_MODELS: jsonArray(ModelProfileSchema).default([]),
  AI_PROVIDER_LIMITS: jsonRecord(LimitsSchema).default({}),
  AI_GLOBAL_CONCURRENCY: int(1, 500, 8),
  AI_DAILY_REQUEST_LIMIT: int(1, 1_000_000, 1500),
  AI_STUDIO_DAILY_LIMIT: int(1, 1_000_000, 300),
  AI_WORKSHOP_DAILY_LIMIT: int(1, 1_000_000, 800),
  AI_KILL_SWITCH: flag.default(false),
  AI_MAX_ATTEMPTS: int(1, 3, 2),
  AI_QUEUE_WAIT_MS: int(0, 25_000, 12_000),
  /** OpenRouter: `deny` routes only to endpoints that do not collect data (may leave none free). */
  OPENROUTER_DATA_COLLECTION: z.enum(['deny', 'allow']).default('deny'),
});

export interface AiSettings {
  models: readonly ModelProfile[];
  providerLimits: Readonly<Partial<Record<ProviderId, Limits>>>;
  globalConcurrency: number;
  dailyRequestLimit: number;
  studioDailyLimit: number;
  workshopDailyLimit: number;
  killSwitch: boolean;
  maxAttempts: number;
  queueWaitMs: number;
  openRouterDataCollection: 'deny' | 'allow';
}

export class AiSettingsError extends Error {
  override readonly name = 'AiSettingsError';
}

export function parseAiSettings(env: Record<string, unknown>): AiSettings {
  const normalized = Object.fromEntries(
    Object.keys(AiEnvSchema.shape).map((key) => {
      const value = env[key];
      if (typeof value === 'string') return [key, value.trim() === '' ? undefined : value];
      // wrangler.jsonc may give JSON vars as objects; numbers and booleans arrive typed.
      if (value !== null && typeof value === 'object') return [key, JSON.stringify(value)];
      return [key, value === undefined ? undefined : String(value)];
    }),
  );
  const parsed = AiEnvSchema.safeParse(normalized);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
    throw new AiSettingsError(`Invalid AI configuration: ${fields.join(', ')}`);
  }
  const raw = parsed.data;
  const models = raw.AI_MODELS.map((entry) => ({
    ...entry,
    key: `${entry.provider}:${entry.model}`,
  }));
  const keys = new Set<string>();
  for (const model of models) {
    if (keys.has(model.key))
      throw new AiSettingsError(`Duplicate model in AI_MODELS: ${model.key}`);
    keys.add(model.key);
    // OpenRouter: only explicitly free variants, so no request can ever be billed.
    if (model.provider === 'openrouter' && !model.model.endsWith(':free')) {
      throw new AiSettingsError('OpenRouter models must be :free variants');
    }
    if (model.reasoning === 'off' && model.provider !== 'workers-ai') {
      throw new AiSettingsError(`Reasoning cannot be turned off for ${model.key}`);
    }
  }
  return {
    models,
    providerLimits: raw.AI_PROVIDER_LIMITS,
    globalConcurrency: raw.AI_GLOBAL_CONCURRENCY,
    dailyRequestLimit: raw.AI_DAILY_REQUEST_LIMIT,
    studioDailyLimit: raw.AI_STUDIO_DAILY_LIMIT,
    workshopDailyLimit: raw.AI_WORKSHOP_DAILY_LIMIT,
    killSwitch: raw.AI_KILL_SWITCH,
    maxAttempts: raw.AI_MAX_ATTEMPTS,
    queueWaitMs: raw.AI_QUEUE_WAIT_MS,
    openRouterDataCollection: raw.OPENROUTER_DATA_COLLECTION,
  };
}

export function modelsFor(settings: AiSettings, purpose: AiPurpose): ModelProfile[] {
  return settings.models.filter((model) => model.purposes.includes(purpose));
}

/** Daily budget shared by creator rehearsals and connection tests (`AI_STUDIO_DAILY_LIMIT`). */
export const STUDIO_BUDGET_KEYS: readonly string[] = ['studio:all'];

const MINUTE = 60_000;

/** The coordinator's configuration, derived from the same settings in every isolate. */
export function coordinatorConfig(settings: AiSettings): CoordinatorConfig {
  return {
    models: Object.fromEntries(
      settings.models.map((model) => [
        model.key,
        { provider: model.provider, limits: model.limits },
      ]),
    ),
    providers: settings.providerLimits as Record<string, Limits>,
    global: { concurrency: settings.globalConcurrency, requestsPerDay: settings.dailyRequestLimit },
    budgets: { studio: settings.studioDailyLimit, workshop: settings.workshopDailyLimit },
    // Live dialogue keeps headroom: evaluations use at most 80% of a model, tests at most 30%.
    headroom: { dialogue: 1, recovery: 1, evaluation: 0.8, admin: 0.3 },
    queue: { maxWaiting: 120, maxWaitingPerSession: 2 },
    circuit: { failureThreshold: 3, windowMs: 2 * MINUTE, openMs: 30_000, maxOpenMs: 10 * MINUTE },
    leaseMs: 90_000,
    killSwitch: settings.killSwitch,
    resultTtlMs: 15 * MINUTE,
    jobTtlMs: 2 * 60 * MINUTE,
    affinityTtlMs: 6 * 60 * MINUTE,
  };
}
