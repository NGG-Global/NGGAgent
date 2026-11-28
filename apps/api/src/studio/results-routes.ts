import { Hono } from 'hono';
import type { Context } from 'hono';
import { ReviewRequestSchema } from '@ngg/shared';
import type { EvaluationJobStatus } from '@ngg/shared';
import { applyReview } from '../evaluation/review';
import { AppError } from '../http/errors';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';
import { evaluateAsCreator } from './creator-evaluation';
import type { KnowledgeResolver, LiveResolver } from './rehearsal-routes';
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
      const outcome = await evaluateAsCreator(
        {
          results: results(c),
          live: (await resolveLive?.(c)) ?? null,
          knowledge: (await resolveKnowledge?.(c)) ?? null,
          mode: c.get('config').mode,
        },
        userId,
        c.req.param('sessionId'),
        { retry: c.req.query('retry') === '1' },
      );
      if (outcome.kind === 'pending') {
        return c.json<EvaluationJobStatus>(
          { status: outcome.status, retryAfterMs: outcome.retryAfterMs },
          202,
        );
      }
      return c.json(outcome.report);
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
