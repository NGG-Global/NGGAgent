import { z } from 'zod';
import {
  AiPurposeSchema,
  DataClassificationSchema,
  ProviderIdSchema,
  ProviderKindSchema,
} from './ai';
import { EvaluationResponseSchema } from './session';

/**
 * Administrator view of the AI gateway. Every capacity figure is NGG's own count against the
 * limits NGG configured; none of it is capacity reported by a provider.
 */

export const LimitsViewSchema = z.strictObject({
  rpm: z.number().int().optional(),
  rpd: z.number().int().optional(),
  tpm: z.number().int().optional(),
  tpd: z.number().int().optional(),
  concurrency: z.number().int().optional(),
});
export type LimitsView = z.infer<typeof LimitsViewSchema>;

const UsageSchema = z.strictObject({
  minuteRequests: z.number().int(),
  minuteTokens: z.number().int(),
  dayRequests: z.number().int(),
  dayTokens: z.number().int(),
});

export const FailureKindSchema = z.enum([
  'rate_limited',
  'quota_exhausted',
  'unavailable',
  'timeout',
  'invalid_response',
  'rejected',
  'auth',
  'bad_request',
  'cancelled',
]);

export const ModelObservationSchema = z.strictObject({
  used: UsageSchema,
  estimatedRemaining: z.strictObject({
    minuteRequests: z.number().int().nullable(),
    dayRequests: z.number().int().nullable(),
  }),
  inFlight: z.number().int(),
  cooldownUntil: z.number().nullable(),
  circuit: z.enum(['closed', 'open', 'half_open']),
  latencyEwmaMs: z.number().nullable(),
  lastHour: z.strictObject({
    ok: z.number().int(),
    failed: z.number().int(),
    failureRate: z.number().nullable(),
  }),
  lastFailure: z.strictObject({ kind: FailureKindSchema, at: z.number() }).nullable(),
  lastSuccessAt: z.number().nullable(),
});

export const AdminModelSchema = z.strictObject({
  key: z.string(),
  model: z.string(),
  label: z.string().nullable(),
  purposes: z.array(AiPurposeSchema),
  hebrew: z.enum(['strong', 'adequate', 'limited']),
  tier: z.enum(['standard', 'advanced']),
  contextTokens: z.number().int(),
  maxOutputTokens: z.number().int(),
  json: z.boolean(),
  license: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  limits: LimitsViewSchema,
  observed: ModelObservationSchema.nullable(),
});
export type AdminModel = z.infer<typeof AdminModelSchema>;

export const PrivacyClassSchema = z.enum([
  'no-training',
  'free-tier-review',
  'upstream-dependent',
  'self-hosted',
  'local',
]);

export const AdminProviderSchema = z.strictObject({
  id: ProviderIdSchema,
  kind: ProviderKindSchema,
  privacy: PrivacyClassSchema,
  approvedDataClasses: z.array(DataClassificationSchema),
  /** Credentials or binding present (values are never returned). */
  configured: z.boolean(),
  /** Configured, listed in the provider order, and the gateway is live. */
  enabled: z.boolean(),
  capabilities: z
    .strictObject({
      multiTurn: z.boolean(),
      systemInstructions: z.boolean(),
      streaming: z.boolean(),
      jsonOutput: z.enum(['schema', 'object', 'none']),
      usageReporting: z.boolean(),
      rateLimitHeaders: z.boolean(),
    })
    .nullable(),
  limits: LimitsViewSchema,
  used: UsageSchema.nullable(),
  cooldownUntil: z.number().nullable(),
  models: z.array(AdminModelSchema),
});
export type AdminProvider = z.infer<typeof AdminProviderSchema>;

export const AiProblemSchema = z.enum([
  'demo_mode',
  'settings_invalid',
  'no_coordinator',
  'no_models',
]);

export const AiAdminStatusSchema = z.strictObject({
  live: z.boolean(),
  /** Why live AI is not running, if it is not. */
  problem: AiProblemSchema.nullable(),
  killSwitch: z.strictObject({
    environment: z.boolean(),
    runtime: z.boolean(),
    effective: z.boolean(),
  }),
  coordinator: z.boolean(),
  providers: z.array(AdminProviderSchema),
  global: z
    .strictObject({
      inFlight: z.number().int(),
      concurrency: z.number().int(),
      dayRequests: z.number().int(),
      requestsPerDay: z.number().int(),
    })
    .nullable(),
  budgets: z.array(
    z.strictObject({ key: z.string(), dayRequests: z.number().int(), limit: z.number().int() }),
  ),
  queue: z
    .strictObject({
      dialogue: z.number().int(),
      recovery: z.number().int(),
      evaluation: z.number().int(),
      admin: z.number().int(),
    })
    .nullable(),
  generatedAt: z.iso.datetime(),
});
export type AiAdminStatus = z.infer<typeof AiAdminStatusSchema>;

export const ProviderTestResultSchema = z.strictObject({
  ok: z.boolean(),
  provider: ProviderIdSchema,
  model: z.string().nullable(),
  latencyMs: z.number().int().nullable(),
  /** Failure category only; never a provider message. */
  failure: z.string().nullable(),
  simulated: z.boolean(),
});
export type ProviderTestResult = z.infer<typeof ProviderTestResultSchema>;

export const KillSwitchRequestSchema = z.strictObject({ enabled: z.boolean() });

/** An evaluation that is waiting for capacity: the client resumes it after `retryAfterMs`. */
export const RehearsalJobSchema = z.strictObject({
  jobId: z.string().min(1).max(200),
  status: z.enum(['queued', 'running']),
  retryAfterMs: z.number().int().min(0),
});
export type RehearsalJob = z.infer<typeof RehearsalJobSchema>;

export const RehearsalEvaluationResultSchema = z.union([
  EvaluationResponseSchema,
  RehearsalJobSchema,
]);
