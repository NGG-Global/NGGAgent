import { z } from 'zod';
import { EvaluationModeSchema, EvaluationScaleSchema, ScoringAnchorsSchema } from './builder';
import { SessionMessageSchema } from './participant';
import { EVALUATION_LIMITS, EvaluationResponseSchema, SessionCompletionSchema } from './session';
import { SlugSchema } from './simulation';

/**
 * Results of published simulations and human review of their evaluations (Phase 8), for the
 * creator workspace only. Participants never receive these shapes: no reviewer identities,
 * review reasons or original AI reports reach them.
 */

export const ResultEvaluationSummarySchema = z.strictObject({
  status: z.enum(['none', 'ready']),
  mode: EvaluationModeSchema.nullable(),
  overallStatus: z.enum(['assessed', 'insufficient_evidence']).nullable(),
  /** Percentage of the scale; null when not scored or not enough evidence. */
  score: z.number().int().min(0).max(100).nullable(),
  passed: z.boolean().nullable(),
  /** 0 until a person reviewed the evaluation. */
  reviewRevision: z.number().int().min(0),
  evaluatorVersion: z.string().nullable(),
  simulated: z.boolean(),
});
export type ResultEvaluationSummary = z.infer<typeof ResultEvaluationSummarySchema>;

export const SessionResultSchema = z.strictObject({
  sessionId: z.uuid(),
  version: z.number().int().min(1),
  linkLabel: z.string(),
  /** The name the participant chose, if any; removed with the transcript under retention. */
  participant: z.string().nullable(),
  status: z.enum(['active', 'ended', 'expired']),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  learnerTurns: z.number().int().min(0),
  completion: SessionCompletionSchema.nullable(),
  /** The conversation was deleted under the retention policy. */
  transcriptRemoved: z.boolean(),
  evaluation: ResultEvaluationSummarySchema,
});
export type SessionResult = z.infer<typeof SessionResultSchema>;

export const SimulationResultsSchema = z.strictObject({
  sessions: z.array(SessionResultSchema),
  /** More sessions exist than are listed (the most recent are shown). */
  truncated: z.boolean(),
});
export type SimulationResults = z.infer<typeof SimulationResultsSchema>;

export const RESULTS_PAGE_SIZE = 200;

/** One change a reviewer made, as recorded in the audit history. */
export const ReviewChangeSchema = z.strictObject({
  /** Null for report-level fields (the summary). */
  criterionId: SlugSchema.nullable(),
  field: z.enum(['status', 'score', 'explanation', 'summary']),
  from: z.union([z.string().max(2000), z.number(), z.null()]),
  to: z.union([z.string().max(2000), z.number(), z.null()]),
});
export type ReviewChange = z.infer<typeof ReviewChangeSchema>;

export const ReviewEntrySchema = z.strictObject({
  revision: z.number().int().min(1),
  /** Display name of the reviewer; null if the profile no longer exists. */
  reviewer: z.string().nullable(),
  reason: z.string(),
  changes: z.array(ReviewChangeSchema),
  createdAt: z.iso.datetime(),
});
export type ReviewEntry = z.infer<typeof ReviewEntrySchema>;

/** The rubric as reviewers need it: labels, scale and anchors (from the evaluator projection). */
export const ReviewRubricSchema = z.strictObject({
  mode: EvaluationModeSchema,
  scale: EvaluationScaleSchema,
  passingScore: z.number().int().min(0).max(100).nullable(),
  criteria: z.array(
    z.strictObject({
      id: SlugSchema,
      label: z.string(),
      description: z.string(),
      weight: z.number().int().min(1).max(5),
      anchors: ScoringAnchorsSchema,
    }),
  ),
});
export type ReviewRubric = z.infer<typeof ReviewRubricSchema>;

export const SessionEvaluationDetailSchema = z.strictObject({
  simulationId: z.uuid(),
  simulationTitle: z.string(),
  characterName: z.string(),
  session: SessionResultSchema,
  transcript: z.array(SessionMessageSchema),
  /** Participant messages containing text that resembles instructions to an AI system. */
  flaggedMessages: z.array(z.number().int().min(1)),
  /** The effective report (what the participant sees). */
  report: EvaluationResponseSchema.nullable(),
  /** The AI's report before the first review; null if never reviewed. */
  originalReport: EvaluationResponseSchema.nullable(),
  reviews: z.array(ReviewEntrySchema),
  rubric: ReviewRubricSchema,
  /** Organisation administrators and creators may review and run evaluations. */
  canReview: z.boolean(),
});
export type SessionEvaluationDetail = z.infer<typeof SessionEvaluationDetailSchema>;

/**
 * A human review. The reviewer sends the whole intended state of each changed criterion; the
 * server works out the changes, recomputes the overall result and records the revision.
 * `baseRevision` is the revision the reviewer saw: a stale review is refused.
 */
export const ReviewRequestSchema = z.strictObject({
  baseRevision: z.number().int().min(0),
  reason: z.string().trim().min(3).max(1000),
  criteria: z
    .array(
      z.strictObject({
        criterionId: SlugSchema,
        status: z.enum(['assessed', 'not_assessable']),
        score: z.number().int().nullable(),
        explanation: z.string().trim().max(EVALUATION_LIMITS.text),
      }),
    )
    .max(10),
  summary: z.string().trim().max(2000).optional(),
});
export type ReviewRequest = z.infer<typeof ReviewRequestSchema>;
