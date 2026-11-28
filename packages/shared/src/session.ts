import { z } from 'zod';
import { GenerationInfoSchema } from './api';
import { EvaluationModeSchema, ItemIdSchema, StateVariableKeySchema } from './builder';
import { LIMITS } from './limits';
import { SlugSchema } from './simulation';

export const ConversationRoleSchema = z.enum(['learner', 'character']);
export type ConversationRole = z.infer<typeof ConversationRoleSchema>;

export const ConversationMessageSchema = z.strictObject({
  role: ConversationRoleSchema,
  content: z.string().min(1).max(LIMITS.characterMessageMaxChars),
});
export type ConversationMessage = z.infer<typeof ConversationMessageSchema>;

export const LearnerMessageSchema = z.string().trim().min(1).max(LIMITS.learnerMessageMaxChars);

export const TurnRequestSchema = z.strictObject({
  history: z.array(ConversationMessageSchema).max(LIMITS.historyMaxMessages),
  message: LearnerMessageSchema,
});
export type TurnRequest = z.infer<typeof TurnRequestSchema>;

/** Observable emotional stance of the character, used for UI cues and analytics. */
export const CharacterStateSchema = z.enum(['defensive', 'guarded', 'neutral', 'open', 'engaged']);
export type CharacterState = z.infer<typeof CharacterStateSchema>;

/** Engine limits for state and conversation memory (validated on the server). */
export const ENGINE_LIMITS = {
  memoryNotes: 16,
  memoryNoteChars: 200,
  notesPerTurn: 2,
} as const;

/**
 * The character's runtime state: bounded variables (0-100, enabled ones only), the disclosure
 * stages revealed so far and short notes of facts established in the conversation. Simulation
 * mechanics only; never an assessment of the participant or the character.
 */
export const EngineStateSchema = z.strictObject({
  variables: z.partialRecord(StateVariableKeySchema, z.number().int().min(0).max(100)),
  disclosed: z.array(ItemIdSchema).max(6),
  memory: z
    .array(
      z.strictObject({
        turn: z.number().int().min(1),
        text: z.string().min(1).max(ENGINE_LIMITS.memoryNoteChars),
      }),
    )
    .max(ENGINE_LIMITS.memoryNotes),
  /** Notes removed because memory was full; the prompt says so (nothing is dropped silently). */
  memoryDropped: z.number().int().min(0),
});
export type EngineState = z.infer<typeof EngineStateSchema>;

export const SessionOutcomeSchema = z.enum(['agreement', 'no_agreement', 'breakdown']);
export type SessionOutcome = z.infer<typeof SessionOutcomeSchema>;

export const CompletionReasonSchema = z.enum([
  'participant',
  'turn_limit',
  'time_limit',
  'character',
  'threshold',
  'restarted',
  'expired',
]);
export type CompletionReason = z.infer<typeof CompletionReasonSchema>;

/** How and why a conversation ended. The outcome is null when nothing was decided. */
export const SessionCompletionSchema = z.strictObject({
  reason: CompletionReasonSchema,
  outcome: SessionOutcomeSchema.nullable(),
});
export type SessionCompletion = z.infer<typeof SessionCompletionSchema>;

export const TurnResponseSchema = z.strictObject({
  reply: z.string(),
  characterState: CharacterStateSchema,
  turnIndex: z.number().int().min(1),
  turnsRemaining: z.number().int().min(0),
  generation: GenerationInfoSchema,
  /** Creators only (rehearsals): the state after this turn. Never sent to participants. */
  state: EngineStateSchema.optional(),
  /** Set when this turn ended the conversation. */
  completion: SessionCompletionSchema.nullable().optional(),
});
export type TurnResponse = z.infer<typeof TurnResponseSchema>;

export const EvaluationRequestSchema = z.strictObject({
  transcript: z
    .array(ConversationMessageSchema)
    .min(2)
    .max(LIMITS.historyMaxMessages + 1),
});
export type EvaluationRequest = z.infer<typeof EvaluationRequestSchema>;

/**
 * Exactly what the evaluation model must return. The server validates it and computes
 * the weighted overall score itself rather than trusting model arithmetic.
 *
 * `evidenceRefs` cite utterance numbers: 1-based positions in the transcript as sent,
 * the character's opening line being 1. The server keeps only references to learner
 * utterances that exist.
 */
export const EvaluatorOutputSchema = z.strictObject({
  criteria: z
    .array(
      z.strictObject({
        criterionId: SlugSchema,
        score: z.number().int().min(0).max(100),
        evidence: z.string().max(1000),
        evidenceRefs: z.array(z.number().int().min(1)).max(10),
        suggestion: z.string().max(1000),
      }),
    )
    .min(1)
    .max(10),
  summary: z.string().max(2000),
  strengths: z.array(z.string().max(500)).max(5),
  improvements: z.array(z.string().max(500)).max(5),
  /** Critical mistakes the learner made, by the definition's mistake ids. */
  criticalMistakes: z
    .array(
      z.strictObject({
        mistakeId: SlugSchema,
        evidenceRefs: z.array(z.number().int().min(1)).max(10),
      }),
    )
    .max(8)
    .default([]),
});
export type EvaluatorOutput = z.infer<typeof EvaluatorOutputSchema>;

/**
 * What the learner receives. In `qualitative` mode every score is null: the learner gets
 * evidence, suggestions, strengths and improvements without numbers.
 */
export const EvaluationResponseSchema = z.strictObject({
  mode: EvaluationModeSchema,
  criteria: z
    .array(
      z.strictObject({
        criterionId: SlugSchema,
        score: z.number().int().min(0).max(100).nullable(),
        evidence: z.string().max(1000),
        evidenceRefs: z.array(z.number().int().min(1)).max(10),
        suggestion: z.string().max(1000),
      }),
    )
    .min(1)
    .max(10),
  summary: z.string().max(2000),
  strengths: z.array(z.string().max(500)).max(5),
  improvements: z.array(z.string().max(500)).max(5),
  /** Critical mistakes observed, with their description (evaluator-side text, shown as feedback). */
  criticalMistakes: z
    .array(
      z.strictObject({
        mistakeId: SlugSchema,
        description: z.string().max(500),
        evidenceRefs: z.array(z.number().int().min(1)).max(10),
      }),
    )
    .max(8),
  overallScore: z.number().int().min(0).max(100).nullable(),
  passingScore: z.number().int().min(0).max(100).nullable(),
  /** False whenever a critical mistake occurred, whatever the score. Null in qualitative mode. */
  passed: z.boolean().nullable(),
  generation: GenerationInfoSchema,
});
export type EvaluationResponse = z.infer<typeof EvaluationResponseSchema>;
