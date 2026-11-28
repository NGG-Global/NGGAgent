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

// ---------------------------------------------------------------------------------------------
// Evaluation (Phase 8)
// ---------------------------------------------------------------------------------------------

/** Version of the evaluator (prompt, output contract and scoring rules), stored with each report. */
export const EVALUATOR_VERSION = 'evaluator-2026.11-2';

export const EVALUATION_LIMITS = {
  excerptsPerCriterion: 3,
  quoteChars: 300,
  text: 1000,
  items: 5,
  alternatives: 3,
  /** An overall result needs assessed criteria carrying at least this share of the weight. */
  minimumCoverage: 0.5,
} as const;

const shortText = (max: number = EVALUATION_LIMITS.text) => z.string().trim().max(max);

/** An excerpt the model claims to quote: utterance number and the exact words. */
export const ModelExcerptSchema = z.strictObject({
  n: z.number().int().min(1),
  quote: z.string().max(EVALUATION_LIMITS.quoteChars * 2),
});

/**
 * Exactly what the evaluation model must return. Nothing in it is trusted: quotes are checked
 * against the transcript, scores against the scale, and the overall result is computed by the
 * server from the criteria. `n` is the utterance number in the transcript as sent (the
 * character's opening line is 1).
 */
export const EvaluatorOutputSchema = z.strictObject({
  criteria: z
    .array(
      z.strictObject({
        criterionId: SlugSchema,
        assessable: z.boolean(),
        score: z.number().int().nullable(),
        evidence: z.array(ModelExcerptSchema).max(6),
        explanation: shortText(),
      }),
    )
    .min(1)
    .max(10),
  criticalMistakes: z
    .array(z.strictObject({ mistakeId: SlugSchema, evidence: z.array(ModelExcerptSchema).max(6) }))
    .max(8)
    .default([]),
  strengths: z.array(shortText(500)).max(EVALUATION_LIMITS.items),
  improvements: z.array(shortText(500)).max(EVALUATION_LIMITS.items),
  alternatives: z
    .array(
      z.strictObject({
        n: z.number().int().min(1),
        original: z.string().max(EVALUATION_LIMITS.quoteChars * 2),
        suggested: shortText(500),
        reason: shortText(300),
      }),
    )
    .max(6)
    .default([]),
  nextSteps: z.array(shortText(500)).max(EVALUATION_LIMITS.items),
  limitations: z.array(shortText(500)).max(EVALUATION_LIMITS.items),
  summary: shortText(2000),
});
export type EvaluatorOutput = z.infer<typeof EvaluatorOutputSchema>;

/** A quotation the server found, word for word, in the cited participant message. */
export const VerifiedExcerptSchema = z.strictObject({
  n: z.number().int().min(1),
  quote: z.string().min(1).max(EVALUATION_LIMITS.quoteChars),
});
export type VerifiedExcerpt = z.infer<typeof VerifiedExcerptSchema>;

export const NotAssessableReasonSchema = z.enum([
  /** The assessor found no clear evidence either way (too short, topic never reached). */
  'insufficient_evidence',
  /** The assessor's quotations could not be found in the transcript; the score was discarded. */
  'unverified_evidence',
]);
export type NotAssessableReason = z.infer<typeof NotAssessableReasonSchema>;

export const CriterionResultSchema = z.strictObject({
  criterionId: SlugSchema,
  label: z.string(),
  weight: z.number().int().min(1).max(5),
  status: z.enum(['assessed', 'not_assessable']),
  notAssessableReason: NotAssessableReasonSchema.nullable(),
  /** On the rubric's scale; null when not assessable or in qualitative mode. */
  score: z.number().int().nullable(),
  explanation: z.string().max(EVALUATION_LIMITS.text),
  excerpts: z.array(VerifiedExcerptSchema).max(EVALUATION_LIMITS.excerptsPerCriterion),
  /** Set when a reviewer changed this criterion (participants see that it was reviewed). */
  reviewed: z.boolean(),
});
export type CriterionResult = z.infer<typeof CriterionResultSchema>;

/**
 * The feedback report. In qualitative mode every score and the overall percentage are null.
 * The overall result is the weighted mean of the assessed criteria, as a percentage of the
 * scale; when assessed criteria carry less than half of the weight it is not given
 * ("insufficient_evidence"). Scores are for learning and development, not personnel decisions.
 */
export const EvaluationResponseSchema = z.strictObject({
  schemaVersion: z.literal(2),
  evaluatorVersion: z.string().max(60),
  mode: EvaluationModeSchema,
  scale: z.strictObject({ min: z.number().int(), max: z.number().int() }),
  overall: z.strictObject({
    status: z.enum(['assessed', 'insufficient_evidence']),
    /** Percentage of the scale, 0-100. */
    score: z.number().int().min(0).max(100).nullable(),
    passingScore: z.number().int().min(0).max(100).nullable(),
    /** False whenever a critical mistake occurred, whatever the score. Null if not scored. */
    passed: z.boolean().nullable(),
    assessedCriteria: z.number().int().min(0),
    totalCriteria: z.number().int().min(1),
  }),
  criteria: z.array(CriterionResultSchema).min(1).max(10),
  criticalMistakes: z
    .array(
      z.strictObject({
        mistakeId: SlugSchema,
        description: z.string().max(500),
        /** At least one when produced; empty after the transcript was deleted (retention). */
        excerpts: z.array(VerifiedExcerptSchema).max(EVALUATION_LIMITS.excerptsPerCriterion),
      }),
    )
    .max(8),
  strengths: z.array(z.string().max(500)).max(EVALUATION_LIMITS.items),
  improvements: z.array(z.string().max(500)).max(EVALUATION_LIMITS.items),
  alternatives: z
    .array(
      z.strictObject({
        n: z.number().int().min(1),
        original: z.string().min(1).max(EVALUATION_LIMITS.quoteChars),
        suggested: z.string().max(500),
        reason: z.string().max(300),
      }),
    )
    .max(EVALUATION_LIMITS.alternatives),
  nextSteps: z.array(z.string().max(500)).max(EVALUATION_LIMITS.items),
  /** What limits this assessment, from the assessor and from the server's own checks. */
  limitations: z.array(z.string().max(500)).max(EVALUATION_LIMITS.items + 3),
  summary: z.string().max(2000),
  /**
   * True once the conversation was deleted under the retention policy: quotations and
   * alternative formulations were removed with it; scores and explanations remain.
   */
  evidenceRemoved: z.boolean(),
  /** Set when an authorised reviewer adjusted the report (no reviewer identity for participants). */
  review: z
    .strictObject({ revision: z.number().int().min(1), reviewedAt: z.iso.datetime() })
    .nullable(),
  generation: GenerationInfoSchema,
});
export type EvaluationResponse = z.infer<typeof EvaluationResponseSchema>;

/** Shortens a verified quotation to the stored maximum, marking the cut. */
export function clipExcerpt(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= EVALUATION_LIMITS.quoteChars
    ? trimmed
    : `${trimmed.slice(0, EVALUATION_LIMITS.quoteChars - 1).trimEnd()}…`;
}

/** The version recorded for reports written before evaluator v2 (Phase 7). */
export const LEGACY_EVALUATOR_VERSION = 'evaluator-2026.11-1';

/** Reports stored by the Phase 7 evaluator. Read only, and upgraded on read. */
const LegacyEvaluationReportSchema = z.object({
  mode: EvaluationModeSchema,
  criteria: z
    .array(
      z.object({
        criterionId: SlugSchema,
        score: z.number().int().min(0).max(100).nullable(),
        evidence: z.string().max(1000).default(''),
        evidenceRefs: z.array(z.number().int().min(1)).max(10).default([]),
        suggestion: z.string().max(1000),
      }),
    )
    .min(1)
    .max(10),
  summary: z.string().max(2000),
  strengths: z.array(z.string().max(500)).max(5),
  improvements: z.array(z.string().max(500)).max(5),
  criticalMistakes: z
    .array(
      z.object({
        mistakeId: SlugSchema,
        description: z.string().max(500),
        evidenceRefs: z.array(z.number().int().min(1)).max(10).default([]),
      }),
    )
    .max(8),
  overallScore: z.number().int().min(0).max(100).nullable(),
  passingScore: z.number().int().min(0).max(100).nullable(),
  passed: z.boolean().nullable(),
  generation: GenerationInfoSchema,
});

export interface StoredReportContext {
  /** The rubric's criteria, for labels and weights the old format did not store. */
  criteria: readonly { id: string; label: string; weight: number }[];
  /** The conversation, so old message references become quotations of the cited messages. */
  transcript: readonly { n: number; role: ConversationRole; content: string }[];
}

/**
 * Reads a stored report: the current format as is, a Phase 7 report upgraded (its scores were
 * already percentages; its message references become excerpts of the whole cited message).
 * Anything else is treated as missing, so the feedback is prepared again rather than shown wrong.
 */
export function readEvaluationReport(
  raw: unknown,
  context: StoredReportContext,
): EvaluationResponse | null {
  const current = EvaluationResponseSchema.safeParse(raw);
  if (current.success) return current.data;
  const legacy = LegacyEvaluationReportSchema.safeParse(raw);
  if (!legacy.success) return null;
  const old = legacy.data;
  const rubric = new Map(context.criteria.map((criterion) => [criterion.id, criterion]));
  const learner = new Map(
    context.transcript
      .filter((message) => message.role === 'learner')
      .map((message) => [message.n, message.content]),
  );
  const excerpts = (refs: readonly number[]) =>
    [...new Set(refs)]
      .flatMap((n) => {
        const text = learner.get(n);
        return text?.trim() ? [{ n, quote: clipExcerpt(text) }] : [];
      })
      .slice(0, EVALUATION_LIMITS.excerptsPerCriterion);
  const report: EvaluationResponse = {
    schemaVersion: 2,
    evaluatorVersion: LEGACY_EVALUATOR_VERSION,
    mode: old.mode,
    scale: { min: 0, max: 100 },
    overall: {
      status: 'assessed',
      score: old.overallScore,
      passingScore: old.passingScore,
      passed: old.passed,
      assessedCriteria: old.criteria.length,
      totalCriteria: old.criteria.length,
    },
    criteria: old.criteria.map((criterion) => ({
      criterionId: criterion.criterionId,
      label: rubric.get(criterion.criterionId)?.label ?? criterion.criterionId,
      weight: rubric.get(criterion.criterionId)?.weight ?? 1,
      status: 'assessed',
      notAssessableReason: null,
      score: criterion.score,
      explanation: criterion.evidence,
      excerpts: excerpts(criterion.evidenceRefs),
      reviewed: false,
    })),
    criticalMistakes: old.criticalMistakes.flatMap((mistake) => {
      const found = excerpts(mistake.evidenceRefs);
      return found.length > 0
        ? [{ mistakeId: mistake.mistakeId, description: mistake.description, excerpts: found }]
        : [];
    }),
    strengths: old.strengths,
    improvements: old.improvements,
    alternatives: [],
    nextSteps: old.criteria
      .map((criterion) => criterion.suggestion.trim())
      .filter(Boolean)
      .slice(0, EVALUATION_LIMITS.items),
    limitations: [],
    summary: old.summary,
    evidenceRemoved: false,
    review: null,
    generation: old.generation,
  };
  const checked = EvaluationResponseSchema.safeParse(report);
  return checked.success ? checked.data : null;
}
