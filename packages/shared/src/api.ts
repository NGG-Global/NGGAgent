import { z } from 'zod';
import { ProviderIdSchema, ProviderStatusSchema } from './ai';
import { AuthModeSchema } from './auth';

/** `demo` runs on fixtures and the deterministic mock provider. `live` is reserved for later phases. */
export const AppModeSchema = z.enum(['demo', 'live']);
export type AppMode = z.infer<typeof AppModeSchema>;

export const DeploymentEnvironmentSchema = z.enum(['development', 'preview', 'production']);
export type DeploymentEnvironment = z.infer<typeof DeploymentEnvironmentSchema>;

export const HealthResponseSchema = z.strictObject({
  status: z.literal('ok'),
  service: z.literal('ngg-simulation-studio-api'),
  version: z.string(),
  mode: AppModeSchema,
  environment: DeploymentEnvironmentSchema,
  demoRoutesEnabled: z.boolean(),
  /** How creators sign in. The database is never contacted by the health check. */
  auth: AuthModeSchema,
  database: z.enum(['not_configured', 'configured']),
  timestamp: z.iso.datetime(),
  /** Effective routing order: the providers the gateway would try, in order. */
  providerOrder: z.array(ProviderIdSchema),
  providers: z.array(ProviderStatusSchema),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/** Attached to every AI-generated payload so the UI can label simulated output honestly. */
export const GenerationInfoSchema = z.strictObject({
  mode: AppModeSchema,
  provider: ProviderIdSchema,
  model: z.string(),
  simulated: z.boolean(),
});
export type GenerationInfo = z.infer<typeof GenerationInfoSchema>;

export const ApiErrorCodeSchema = z.enum([
  'bad_request',
  'validation_failed',
  'not_found',
  'payload_too_large',
  'forbidden',
  'rate_limited',
  'ai_unavailable',
  'not_implemented',
  'internal_error',
  'unauthenticated',
  'invalid_credentials',
  'no_app_access',
  'auth_unavailable',
  'database_unavailable',
  'conflict',
  'capacity_exceeded',
  'ai_paused',
  'unsupported_media_type',
  'storage_unavailable',
  'access_code_required',
  'access_code_invalid',
  'access_code_locked',
  'sign_in_required',
  'not_member',
  'link_full',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.strictObject({
  error: z.strictObject({
    code: ApiErrorCodeSchema,
    message: z.string(),
    requestId: z.string().optional(),
    issues: z.array(z.strictObject({ path: z.string(), message: z.string() })).optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** GET /api/health/database: whether the Worker reaches schema ngg_simulation. No details leak. */
export const DatabaseHealthSchema = z.strictObject({
  status: z.enum(['ok', 'not_configured', 'unavailable']),
  reason: z
    .enum([
      'authentication_failed',
      'authorization_rejected',
      'user_or_tenant_not_found',
      'tls_failed',
      'host_not_found',
      'connection_refused',
      'timeout',
      'too_many_connections',
      'database_not_found',
      'schema_missing',
      'permission_denied',
      'error',
    ])
    .optional(),
  /** Standard error code only (SQLSTATE or system code), never a message or host. */
  code: z
    .string()
    .regex(/^[A-Z0-9_]{2,20}$/)
    .optional(),
  checkedAt: z.iso.datetime(),
});
export type DatabaseHealth = z.infer<typeof DatabaseHealthSchema>;
