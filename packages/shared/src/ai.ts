import { z } from 'zod';

/** Every AI provider the gateway knows about. Only `mock` is implemented in Phase 1. */
export const ProviderIdSchema = z.enum([
  'mock',
  'gemini',
  'groq',
  'workers-ai',
  'openrouter',
  'ollama',
]);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

/** Why the AI is being called. The character and the evaluator are separate purposes. */
export const AiPurposeSchema = z.enum(['roleplay', 'evaluation']);
export type AiPurpose = z.infer<typeof AiPurposeSchema>;

/**
 * Sensitivity of the content in a request. The gateway refuses to send a class of
 * data to a provider that is not approved for it.
 */
export const DataClassificationSchema = z.enum(['fictional', 'internal', 'personal']);
export type DataClassification = z.infer<typeof DataClassificationSchema>;

export const ProviderKindSchema = z.enum(['deterministic-mock', 'cloud-free-tier', 'self-hosted']);
export type ProviderKind = z.infer<typeof ProviderKindSchema>;

/** Public, non-secret description of a provider, exposed by the health endpoint. */
export const ProviderStatusSchema = z.strictObject({
  id: ProviderIdSchema,
  kind: ProviderKindSchema,
  implemented: z.boolean(),
  configured: z.boolean(),
  enabled: z.boolean(),
  approvedDataClasses: z.array(DataClassificationSchema),
});
export type ProviderStatus = z.infer<typeof ProviderStatusSchema>;
