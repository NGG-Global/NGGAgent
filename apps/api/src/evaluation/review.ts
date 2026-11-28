import { EvaluationResponseSchema } from '@ngg/shared';
import type { EvaluationResponse, ReviewChange, ReviewRequest } from '@ngg/shared';
import { overallResult } from '../engines/evaluation';
import { AppError } from '../http/errors';

/**
 * Applies a human review to the effective report (Phase 8). The reviewer's input is checked
 * against the report and its scale; the changes are worked out here (not taken from the
 * client), changed criteria are marked as reviewed, and the overall result is recomputed by
 * the same code as for AI evaluations. Quotations are never added or edited by a review.
 */
export function applyReview(
  current: EvaluationResponse,
  request: ReviewRequest,
  now: Date,
): { report: EvaluationResponse; changes: ReviewChange[] } {
  const changes: ReviewChange[] = [];
  const byId = new Map(request.criteria.map((criterion) => [criterion.criterionId, criterion]));
  for (const id of byId.keys()) {
    if (!current.criteria.some((criterion) => criterion.criterionId === id)) {
      throw new AppError('validation_failed', 'Unknown criterion', [
        { path: 'criteria', message: 'unknown_criterion' },
      ]);
    }
  }
  const scored = current.mode === 'scored';
  const { min, max } = current.scale;

  const criteria = current.criteria.map((criterion) => {
    const edit = byId.get(criterion.criterionId);
    if (!edit) return criterion;
    const assessed = edit.status === 'assessed';
    const score = assessed && scored ? edit.score : null;
    if (assessed && scored && (score === null || score < min || score > max)) {
      throw new AppError('validation_failed', 'The score is not on the scale', [
        { path: `criteria.${criterion.criterionId}.score`, message: 'out_of_range' },
      ]);
    }
    const record = (
      field: ReviewChange['field'],
      from: ReviewChange['from'],
      to: ReviewChange['to'],
    ) => {
      if (from !== to) changes.push({ criterionId: criterion.criterionId, field, from, to });
    };
    record('status', criterion.status, edit.status);
    record('score', criterion.score, score);
    record('explanation', criterion.explanation, edit.explanation);
    const changed =
      criterion.status !== edit.status ||
      criterion.score !== score ||
      criterion.explanation !== edit.explanation;
    if (!changed) return criterion;
    return {
      ...criterion,
      status: edit.status,
      notAssessableReason: assessed
        ? null
        : (criterion.notAssessableReason ?? 'insufficient_evidence'),
      score,
      explanation: edit.explanation,
      reviewed: true,
    };
  });

  const summary = request.summary ?? current.summary;
  if (summary !== current.summary) {
    changes.push({ criterionId: null, field: 'summary', from: current.summary, to: summary });
  }
  if (changes.length === 0) {
    throw new AppError('validation_failed', 'The review does not change anything', [
      { path: 'criteria', message: 'no_changes' },
    ]);
  }

  const overall = overallResult(criteria, {
    mode: current.mode,
    scale: current.scale,
    passingScore: current.overall.passingScore,
    criticalMistakes: current.criticalMistakes.length,
  });
  const report = EvaluationResponseSchema.parse({
    ...current,
    criteria,
    summary,
    overall,
    review: { revision: request.baseRevision + 1, reviewedAt: now.toISOString() },
  });
  return { report, changes };
}
