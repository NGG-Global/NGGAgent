import { Hono } from 'hono';
import type { Context } from 'hono';
import { ReviewRequestSchema } from '@ngg/shared';
import type { EvaluationJobStatus, EvaluationResponse } from '@ngg/shared';
import { rehearsalGateway } from '../demo/rehearsal';
import { runEvaluation } from '../engines/evaluation';
import { advanceEvaluationJob, evaluationJobId } from '../evaluation/jobs';
import { applyReview } from '../evaluation/review';
import { AppError } from '../http/errors';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';
import type { KnowledgeResolver, LiveResolver } from './rehearsal-routes';
import { evaluationQuery, excerptsFor } from './rehearsal-routes';
import type { ResultsRepository } from './results';

/**
 * Results of published simulations and human review (Phase 8), for organisation
 * administrators and creators. Mounted under /api/studio; `userId` is the signed-in user, and
 * writes are same-site only (checked by the studio router before these handlers).
 *
 * A creator can produce the feedback for a finished session the participant never opened.
 * It uses the same job id as the participant's request, so the two can never both run.
 */
export function resultsRoutes(
  results: (c: Context<AppEnv>) => ResultsRepository,
  user: (c: Context<AppEnv>) => Promise<string>,
  write: (c: Context<AppEnv>) => Promise<string>,
  resolveLive?: LiveResolver,
  resolveKnowledge?: KnowledgeResolver,
) {
  return new Hono<AppEnv>()
    .get('/simulations/:id/results', async (c) => {
      return c.json(await results(c).list(await user(c), c.req.param('id')));
    })
    .get('/sessions/:sessionId/evaluation', async (c) => {
      return c.json(await results(c).detail(await user(c), c.req.param('sessionId')));
    })
    .post('/sessions/:sessionId/evaluation', async (c) => {
      const userId = await write(c);
      c.set('userId', userId);
      const repo = results(c);
      const sessionId = c.req.param('sessionId');
      const input = await repo.evaluatorInput(userId, sessionId);
      if (input.report) return c.json(input.report);
      if (input.status === 'active')
        throw new AppError('conflict', 'The conversation is in progress');
      if (!input.transcript.some((m) => m.role === 'learner')) {
        throw new AppError('conflict', 'There is nothing to give feedback on');
      }

      const evaluate = async (gateway: Parameters<typeof runEvaluation>[0], live: boolean) => {
        const transcript = input.transcript.map((m) => ({ role: m.role, content: m.content }));
        const knowledge = await excerptsFor(
          await resolveKnowledge?.(c),
          input.definition,
          'evaluator',
          evaluationQuery(input.definition, transcript),
        );
        const jobId = evaluationJobId(sessionId);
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
              waitMs: 3000,
            },
          },
        );
      };
      const stored = async (report: EvaluationResponse) => {
        await repo.store(userId, sessionId, report);
        return (await repo.evaluatorInput(userId, sessionId)).report ?? report;
      };

      const live = await resolveLive?.(c);
      if (!live) {
        if (c.get('config').mode === 'live') {
          throw new AppError('ai_unavailable', 'Live AI is not available');
        }
        // Demo mode with a database: the deterministic mock, labelled simulated.
        return c.json(await stored(await evaluate(rehearsalGateway(input.definition), false)));
      }
      const outcome = await advanceEvaluationJob(
        live.coordinator,
        evaluationJobId(sessionId),
        () => evaluate(live.gateway, true),
        { submit: { payload: { sessionId } }, retry: c.req.query('retry') === '1' },
      );
      if (outcome.kind === 'failed') {
        throw new AppError('ai_unavailable', 'The evaluation could not be completed');
      }
      if (outcome.kind === 'pending') {
        return c.json<EvaluationJobStatus>(
          { status: outcome.status, retryAfterMs: outcome.retryAfterMs },
          202,
        );
      }
      return c.json(await stored(outcome.report));
    })
    .post('/sessions/:sessionId/evaluation/reviews', async (c) => {
      const userId = await write(c);
      const body = await readJson(c, ReviewRequestSchema);
      const repo = results(c);
      const sessionId = c.req.param('sessionId');
      const current = await repo.current(userId, sessionId);
      if (current.revision !== body.baseRevision) {
        throw new AppError('conflict', 'The evaluation was changed by someone else');
      }
      const { report, changes } = applyReview(current.report, body, new Date());
      await repo.review(
        userId,
        current.evaluationId,
        body.baseRevision,
        report,
        changes,
        body.reason,
      );
      console.warn(
        JSON.stringify({
          event: 'evaluation_reviewed',
          requestId: c.get('requestId'),
          revision: body.baseRevision + 1,
          changes: changes.length,
        }),
      );
      return c.json(await repo.detail(userId, sessionId));
    });
}
