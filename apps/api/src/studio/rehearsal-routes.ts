import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  RehearsalEvaluationRequestSchema,
  RehearsalTurnRequestSchema,
  rehearsalIssues,
} from '@ngg/shared';
import type { EvaluationResponse, RehearsalJob, SimulationDefinition } from '@ngg/shared';
import { GatewayUnavailableError } from '../ai/gateway';
import type { AIGateway, CoordinatorClient } from '../ai/gateway';
import { STUDIO_BUDGET_KEYS } from '../ai/settings';
import { rehearsalGateway } from '../demo/rehearsal';
import { runEvaluation } from '../engines/evaluation';
import type { PromptExcerpt } from '../engines/knowledge-prompt';
import { runTurn } from '../engines/roleplay';
import { AppError } from '../http/errors';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';
import { characterQuery, evaluatorQuery } from '../knowledge/retrieval';
import type { KnowledgeAudience, KnowledgeRetriever } from '../knowledge/retrieval';

/** Rehearsals run on the draft as sent, so creators can test unsaved changes. */
function ready(definition: SimulationDefinition): SimulationDefinition {
  const issues = rehearsalIssues(definition);
  if (issues.length > 0) {
    throw new AppError(
      'validation_failed',
      'The draft is not ready to rehearse',
      issues.map((issue) => ({ path: issue.path, message: issue.code })),
    );
  }
  return definition;
}

/** Live models for a signed-in creator, when the gateway is live. */
export interface LiveRehearsal {
  gateway: AIGateway;
  coordinator: CoordinatorClient;
  /** Stable per creator: fairness, budgets and job ownership. */
  userKey: string;
}

export type LiveResolver = (c: Context<AppEnv>) => Promise<LiveRehearsal | null>;

/** Knowledge retrieval for a signed-in creator (null in demo mode). */
export type KnowledgeResolver = (c: Context<AppEnv>) => Promise<KnowledgeRetriever | null>;

/**
 * Excerpts for one audience, from the knowledge bases assigned to that audience only: the
 * character never receives evaluator-only knowledge. A retrieval failure is logged and the
 * rehearsal continues without excerpts, so the creator can still test the conversation.
 */
async function excerptsFor(
  retriever: KnowledgeRetriever | null | undefined,
  definition: SimulationDefinition,
  audience: KnowledgeAudience,
  query: string,
): Promise<PromptExcerpt[]> {
  const ids =
    audience === 'character' ? definition.knowledge.character : definition.knowledge.evaluator;
  if (!retriever || ids.length === 0) return [];
  try {
    const excerpts = await retriever.retrieve({
      knowledgeBaseIds: ids,
      query,
      audience,
      dataClasses: [definition.general.dataClassification],
    });
    return excerpts.map((excerpt) => ({
      source: `${excerpt.documentTitle} (v${excerpt.versionNo})`,
      heading: excerpt.heading,
      text: excerpt.text,
    }));
  } catch (error) {
    console.warn(
      JSON.stringify({
        event: 'knowledge_unavailable',
        audience,
        code: error instanceof AppError ? error.code : 'error',
      }),
    );
    return [];
  }
}

const KEY = /^[A-Za-z0-9-]{8,64}$/;
const headerKey = (c: Context<AppEnv>, name: string): string | undefined => {
  const value = c.req.header(name)?.trim();
  return value && KEY.test(value) ? value : undefined;
};

const JOB_LEASE_MS = 60_000;

/**
 * Rehearsal of an unsaved draft. Signed-in creators get the live gateway when it is configured
 * (administrative priority, so live workshops come first); otherwise the deterministic mock,
 * always labelled simulated. Live evaluations are persisted jobs: if no capacity is free, the
 * response is 202 with a retry time and the client resumes the job, so nothing is lost and
 * nothing runs unattended in the background.
 */
function evaluationQuery(
  definition: SimulationDefinition,
  transcript: readonly { role: string; content: string }[],
): string {
  return evaluatorQuery(
    transcript.filter((m) => m.role === 'learner').map((m) => m.content),
    definition.evaluation.criteria.map(
      (criterion) => `${criterion.label} ${criterion.description}`,
    ),
  );
}

export function rehearsalRoutes(resolveLive?: LiveResolver, resolveKnowledge?: KnowledgeResolver) {
  async function runJob(c: Context<AppEnv>, live: LiveRehearsal, jobId: string) {
    const { claimed, job } = await live.coordinator.jobClaim(jobId, JOB_LEASE_MS);
    if (!job) throw new AppError('not_found', 'Evaluation job not found');
    if (!claimed) {
      if (job.status === 'done') return c.json(job.result as EvaluationResponse);
      if (job.status === 'failed') {
        throw new AppError(
          job.error === 'ai_paused' ? 'ai_paused' : 'ai_unavailable',
          'The evaluation could not be completed',
        );
      }
      return c.json<RehearsalJob>({ jobId, status: 'running', retryAfterMs: 3000 }, 202);
    }
    const payload = RehearsalEvaluationRequestSchema.parse(job.payload);
    const knowledge = await excerptsFor(
      await resolveKnowledge?.(c),
      payload.definition,
      'evaluator',
      evaluationQuery(payload.definition, payload.transcript),
    );
    try {
      const result = await runEvaluation(
        live.gateway,
        { id: 'rehearsal', definition: payload.definition },
        payload.transcript,
        {
          mode: 'live',
          knowledge,
          routing: {
            priority: 'evaluation',
            sessionKey: live.userKey,
            budgetKeys: STUDIO_BUDGET_KEYS,
            requestKey: `job:${jobId}`,
            waitMs: 3000,
            signal: c.req.raw.signal,
          },
        },
      );
      await live.coordinator.jobFinish(jobId, { result });
      return c.json(result);
    } catch (error) {
      if (
        error instanceof GatewayUnavailableError &&
        (error.reason === 'capacity' || error.reason === 'queue_full')
      ) {
        await live.coordinator.jobRelease(jobId);
        const retryAfterMs = Math.min(30_000, Math.max(2000, error.retryAfterMs ?? 5000));
        return c.json<RehearsalJob>({ jobId, status: 'queued', retryAfterMs }, 202);
      }
      const code =
        error instanceof GatewayUnavailableError && error.reason === 'kill_switch'
          ? 'ai_paused'
          : 'ai_unavailable';
      await live.coordinator.jobFinish(jobId, { error: code });
      throw error;
    }
  }

  return new Hono<AppEnv>()
    .post('/turns', async (c) => {
      const body = await readJson(c, RehearsalTurnRequestSchema);
      const definition = ready(body.definition);
      const lastCharacterLine = body.history.findLast((m) => m.role === 'character')?.content;
      const knowledge = await excerptsFor(
        await resolveKnowledge?.(c),
        definition,
        'character',
        characterQuery(body.message, lastCharacterLine),
      );
      const live = await resolveLive?.(c);
      const turn = {
        history: body.history,
        message: body.message,
        state: body.state,
        elapsedMinutes: body.elapsedMinutes,
      };
      if (!live) {
        return c.json(
          await runTurn(rehearsalGateway(definition), { id: 'rehearsal', definition }, turn, {
            mode: 'demo',
            knowledge,
            includeState: true,
          }),
        );
      }
      const conversation = headerKey(c, 'x-ngg-conversation') ?? 'default';
      const idempotency = headerKey(c, 'idempotency-key');
      return c.json(
        await runTurn(live.gateway, { id: 'rehearsal', definition }, turn, {
          mode: 'live',
          knowledge,
          includeState: true,
          affinityKey: `roleplay:rehearsal:${live.userKey}:${conversation}`,
          routing: {
            priority: 'admin',
            sessionKey: live.userKey,
            budgetKeys: STUDIO_BUDGET_KEYS,
            ...(idempotency ? { requestKey: `turn:${live.userKey}:${idempotency}` } : {}),
            signal: c.req.raw.signal,
          },
        }),
      );
    })
    .post('/evaluation', async (c) => {
      const body = await readJson(c, RehearsalEvaluationRequestSchema);
      const definition = ready(body.definition);
      const live = await resolveLive?.(c);
      if (!live) {
        const knowledge = await excerptsFor(
          await resolveKnowledge?.(c),
          definition,
          'evaluator',
          evaluationQuery(definition, body.transcript),
        );
        return c.json(
          await runEvaluation(
            rehearsalGateway(definition),
            { id: 'rehearsal', definition },
            body.transcript,
            { mode: 'demo', knowledge },
          ),
        );
      }
      const key = headerKey(c, 'idempotency-key') ?? crypto.randomUUID();
      const jobId = `${live.userKey}:${key}`;
      await live.coordinator.jobSubmit(jobId, 'evaluation', body);
      return runJob(c, live, jobId);
    })
    .post('/jobs/:id/run', async (c) => {
      const live = await resolveLive?.(c);
      const jobId = c.req.param('id');
      // A creator can only resume their own jobs.
      if (!live || !jobId.startsWith(`${live.userKey}:`))
        throw new AppError('not_found', 'Evaluation job not found');
      return runJob(c, live, jobId);
    });
}
