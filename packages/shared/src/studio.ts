import { z } from 'zod';
import { KnowledgeRefSchema, SimulationDefinitionSchema } from './builder';
import { LocaleSchema } from './locale';
import {
  ConversationMessageSchema,
  EngineStateSchema,
  LearnerMessageSchema,
  SessionCompletionSchema,
} from './session';
import { LIMITS } from './limits';
import {
  SimulationCategorySchema,
  SimulationReferenceSchema,
  SimulationStatusSchema,
} from './simulation';

/**
 * Creator (studio) API for the no-code builder. The same contracts serve the database
 * (`/api/studio/*`, signed-in creators) and demo mode (`/api/demo/studio/*`, where drafts
 * live in the browser).
 */

/** A simulation id: a database uuid, a demo example slug or a browser draft id. */
export const StudioIdSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** Where a simulation is stored: the database, a built-in demo example, or this browser. */
export const StudioSourceSchema = z.enum(['database', 'example', 'browser']);
export type StudioSource = z.infer<typeof StudioSourceSchema>;

export const StudioSimulationRowSchema = z.strictObject({
  id: StudioIdSchema,
  reference: SimulationReferenceSchema,
  title: z.string(),
  category: SimulationCategorySchema,
  status: SimulationStatusSchema,
  clientName: z.string(),
  organizationId: z.uuid().nullable(),
  organizationName: z.string().nullable(),
  estimatedMinutes: z.number().int().nullable(),
  maxTurns: z.number().int().nullable(),
  criteriaCount: z.number().int().min(0),
  /** Increases with every saved change; used to detect concurrent edits. */
  revision: z.number().int().min(1),
  updatedAt: z.iso.datetime(),
  source: StudioSourceSchema,
  /** False for viewers and for built-in examples (an edit creates a copy). */
  canEdit: z.boolean(),
});
export type StudioSimulationRow = z.infer<typeof StudioSimulationRowSchema>;

export const StudioSimulationListSchema = z.strictObject({
  simulations: z.array(StudioSimulationRowSchema),
});

export const StudioSimulationDetailSchema = z.strictObject({
  simulation: StudioSimulationRowSchema,
  definition: SimulationDefinitionSchema,
});
export type StudioSimulationDetail = z.infer<typeof StudioSimulationDetailSchema>;

export const TemplateIdSchema = z.enum([
  'defensive-employee-feedback',
  'promotion-expectations',
  'workplace-conflict',
]);
export type TemplateId = z.infer<typeof TemplateIdSchema>;

export const SimulationTemplateSchema = z.strictObject({
  id: TemplateIdSchema,
  definition: SimulationDefinitionSchema,
});
export type SimulationTemplate = z.infer<typeof SimulationTemplateSchema>;

export const TemplateListSchema = z.strictObject({ templates: z.array(SimulationTemplateSchema) });

export const CreateSimulationSourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('blank'), locale: LocaleSchema }),
  z.strictObject({ kind: z.literal('template'), templateId: TemplateIdSchema }),
  z.strictObject({ kind: z.literal('import'), definition: SimulationDefinitionSchema }),
]);
export type CreateSimulationSource = z.infer<typeof CreateSimulationSourceSchema>;

export const CreateSimulationRequestSchema = z.strictObject({
  /** Required when the creator may write in more than one organisation. */
  organizationId: z.uuid().optional(),
  source: CreateSimulationSourceSchema,
});
export type CreateSimulationRequest = z.infer<typeof CreateSimulationRequestSchema>;

export const SaveDraftRequestSchema = z.strictObject({
  definition: SimulationDefinitionSchema,
  /** The revision the editor started from. A different stored revision means a conflict. */
  baseRevision: z.number().int().min(1),
});
export type SaveDraftRequest = z.infer<typeof SaveDraftRequestSchema>;

export const SaveDraftResponseSchema = z.strictObject({
  revision: z.number().int().min(1),
  updatedAt: z.iso.datetime(),
  /** Knowledge base references dropped because they do not exist in the organisation. */
  droppedKnowledge: z.array(KnowledgeRefSchema),
});
export type SaveDraftResponse = z.infer<typeof SaveDraftResponseSchema>;

export const KnowledgeBaseOptionSchema = z.strictObject({
  id: KnowledgeRefSchema,
  name: z.string(),
  description: z.string(),
  /** Documents with a ready version (used for retrieval). */
  documentCount: z.number().int().min(0),
  /** Archived knowledge bases stay assigned but are not searched. */
  archived: z.boolean().optional(),
});
export type KnowledgeBaseOption = z.infer<typeof KnowledgeBaseOptionSchema>;

export const KnowledgeBaseListSchema = z.strictObject({
  knowledgeBases: z.array(KnowledgeBaseOptionSchema),
});

/** A rehearsal turn for an unsaved draft, run through the engines with the mock provider. */
export const RehearsalTurnRequestSchema = z.strictObject({
  definition: SimulationDefinitionSchema,
  history: z.array(ConversationMessageSchema).max(LIMITS.historyMaxMessages),
  message: LearnerMessageSchema,
  /** The state returned with the previous turn; omitted for the first turn. */
  state: EngineStateSchema.optional(),
  /** Minutes since the rehearsal started, for time-limited simulations. */
  elapsedMinutes: z.number().min(0).max(10_000).optional(),
});
export type RehearsalTurnRequest = z.infer<typeof RehearsalTurnRequestSchema>;

export const RehearsalEvaluationRequestSchema = z.strictObject({
  definition: SimulationDefinitionSchema,
  transcript: z
    .array(ConversationMessageSchema)
    .min(2)
    .max(LIMITS.historyMaxMessages + 1),
  /** How the rehearsal ended, when it ended on its own; given to the evaluator as context. */
  completion: SessionCompletionSchema.nullable().optional(),
});
export type RehearsalEvaluationRequest = z.infer<typeof RehearsalEvaluationRequestSchema>;
