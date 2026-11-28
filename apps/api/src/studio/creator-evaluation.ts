import type { AppMode, EvaluationResponse } from '@ngg/shared';
import { rehearsalGateway } from '../demo/rehearsal';
import { runEvaluation } from '../engines/evaluation';
import { advanceEvaluationJob, evaluationJobId } from '../evaluation/jobs';
import type { EvaluationJobOutcome } from '../evaluation/jobs';
import { AppError } from '../http/errors';
import type { KnowledgeRetriever } from '../knowledge/retrieval';
import type { LiveRehearsal } from './rehearsal-routes';
import { evaluationQuery, excerptsFor } from './rehearsal-routes';
import type { ResultsRepository } from './results';

export interface CreatorEvaluationDeps {
  results: ResultsRepository;
  /** Live models; null in demo mode (the labelled mock) or when live AI is unavailable. */
  live: LiveRehearsal | null;
  knowledge: KnowledgeRetriever | null;
  mode: AppMode;
}

export type CreatorEvaluationOutcome = Exclude<EvaluationJobOutcome, { kind: 'failed' }>;

/**
 * Prepares a finished session's feedback on behalf of a creator or facilitator. Uses the same
 * job id as the participant's request, so the two paths can never both run it, and charges a
 * workshop session's evaluation to the workshop's request budget. Throws when there is
 * nothing to evaluate or the evaluation failed for good.
 */
export async function evaluateAsCreator(
  deps: CreatorEvaluationDeps,
  userId: string,
  sessionId: string,
  options: { retry?: boolean; waitMs?: number } = {},
): Promise<CreatorEvaluationOutcome> {
  const input = await deps.results.evaluatorInput(userId, sessionId);
  if (input.report) return { kind: 'ready', report: input.report };
  if (input.status === 'active') throw new AppError('conflict', 'The conversation is in progress');
  if (!input.transcript.some((m) => m.role === 'learner')) {
    throw new AppError('conflict', 'There is nothing to give feedback on');
  }
  const jobId = evaluationJobId(sessionId);

  const evaluate = async (gateway: Parameters<typeof runEvaluation>[0], live: boolean) => {
    const transcript = input.transcript.map((m) => ({ role: m.role, content: m.content }));
    const knowledge = await excerptsFor(
      deps.knowledge,
      input.definition,
      'evaluator',
      evaluationQuery(input.definition, transcript),
    );
    return runEvaluation(
      gateway,
      { id: input.versionId, definition: input.definition },
      transcript,
      {
        mode: live ? 'live' : 'demo',
        knowledge,
        completion: input.completion,
        routing: {
          priority: 'evaluation',
          sessionKey: `session:${sessionId}`,
          requestKey: `job:${jobId}`,
          totalBudgets: input.workshopBudget ? [input.workshopBudget] : [],
          waitMs: options.waitMs ?? 3000,
        },
      },
    );
  };
  const stored = async (report: EvaluationResponse) => {
    await deps.results.store(userId, sessionId, report);
    return (await deps.results.evaluatorInput(userId, sessionId)).report ?? report;
  };

  if (!deps.live) {
    if (deps.mode === 'live') throw new AppError('ai_unavailable', 'Live AI is not available');
    // Demo mode with a database: the deterministic mock, labelled simulated.
    return {
      kind: 'ready',
      report: await stored(await evaluate(rehearsalGateway(input.definition), false)),
    };
  }
  const live = deps.live;
  const outcome = await advanceEvaluationJob(
    live.coordinator,
    jobId,
    () => evaluate(live.gateway, true),
    { submit: { payload: { sessionId } }, retry: options.retry ?? false },
  );
  if (outcome.kind === 'failed') {
    throw new AppError('ai_unavailable', 'The evaluation could not be completed');
  }
  if (outcome.kind === 'pending') return outcome;
  return { kind: 'ready', report: await stored(outcome.report) };
}
