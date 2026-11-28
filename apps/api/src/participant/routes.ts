import { Hono } from 'hono';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { streamSSE } from 'hono/streaming';
import {
  LinkTokenSchema,
  ParticipantTurnRequestSchema,
  StartSessionRequestSchema,
} from '@ngg/shared';
import type {
  AppMode,
  EvaluationJobStatus,
  EvaluationResponse,
  ParticipantSessionView,
  ParticipantTurnResult,
  SimulationDefinition,
  TurnStreamEvent,
} from '@ngg/shared';
import { GatewayUnavailableError } from '../ai/gateway';
import type { AIGateway, CoordinatorClient } from '../ai/gateway';
import { runEvaluation } from '../engines/evaluation';
import type { PromptExcerpt } from '../engines/knowledge-prompt';
import { normalizeLearnerText } from '../engines/guardrails';
import { generateTurn } from '../engines/roleplay';
import { characterStateOf, initialState, reconcileState, timeLimitReached } from '../engines/state';
import { AppError } from '../http/errors';
import { requireSameSite } from '../http/same-site';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';
import { characterQuery, evaluatorQuery } from '../knowledge/retrieval';
import type { RetrievedExcerpt } from '../knowledge/retrieval';
import { newToken } from '../studio/publishing';
import type { ParticipantRepository, SessionContext, SessionCredential } from './repository';

export interface ParticipantServices {
  repository: ParticipantRepository;
}
export type ParticipantResolver = (c: Context<AppEnv>) => ParticipantServices | null;

export interface ParticipantAi {
  gateway: AIGateway;
  /** Present for live models (evaluation jobs); null for the labelled demo mock. */
  coordinator: CoordinatorClient | null;
  mode: AppMode;
}
export type ParticipantAiResolver = (
  c: Context<AppEnv>,
  definition: SimulationDefinition,
) => ParticipantAi;

export const SESSION_COOKIE = 'ngg_participant';
const KEY = /^[A-Za-z0-9-]{8,64}$/;
const JOB_LEASE_MS = 60_000;

function readCredential(c: Context<AppEnv>): SessionCredential | null {
  const value = getCookie(c, SESSION_COOKIE);
  const match = value ? /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(value) : null;
  return match?.[1] && match[2] ? { sessionId: match[1], token: match[2] } : null;
}

function requireCredential(c: Context<AppEnv>): SessionCredential {
  const credential = readCredential(c);
  if (!credential) throw new AppError('unauthenticated', 'No participant session');
  return credential;
}

/** HttpOnly, same-site cookie scoped to the API; the browser script never sees the token. */
function writeCredential(c: Context<AppEnv>, credential: SessionCredential, expiresAt: Date): void {
  setCookie(c, SESSION_COOKIE, `${credential.sessionId}.${credential.token}`, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Strict',
    path: '/api',
    expires: expiresAt,
  });
}

const excerptsOf = (excerpts: readonly RetrievedExcerpt[]): PromptExcerpt[] =>
  excerpts.map((excerpt) => ({
    source: `${excerpt.documentTitle} (v${excerpt.versionNo})`,
    heading: excerpt.heading,
    text: excerpt.text,
  }));

function view(
  context: SessionContext,
  evaluation: ParticipantSessionView['evaluation']['status'],
  simulated: boolean,
): ParticipantSessionView {
  const limit = context.definition.dynamics.completion.timeLimitMinutes;
  const limitEnd = limit === null ? null : context.startedAt.getTime() + limit * 60_000;
  const endsAt = new Date(
    Math.min(context.expiresAt.getTime(), limitEnd ?? Number.POSITIVE_INFINITY),
  );
  const state = context.state ?? initialState(context.definition);
  return {
    status: context.request.status,
    simulation: context.simulation,
    transcript: context.transcript,
    learnerTurns: context.transcript.filter((m) => m.role === 'learner').length,
    maxTurns: context.simulation.maxTurns,
    startedAt: context.startedAt.toISOString(),
    endsAt: endsAt.toISOString(),
    timeLimitMinutes: limit,
    characterState: characterStateOf(state),
    completion: context.completion,
    evaluation: { status: context.report ? 'ready' : evaluation, report: context.report },
    canRestart: context.restartCount < context.maxRestarts,
    simulated,
  };
}

/**
 * Participant sessions (`/api/links/*`, `/api/session/*`): link preview and start, resume,
 * turns (streamed when the browser asks for it), explicit completion, restart and the
 * feedback report. Requires the database; demo mode keeps the scripted demo under /api/demo.
 */
export function participantRoutes(resolve: ParticipantResolver, resolveAi: ParticipantAiResolver) {
  const repository = (c: Context<AppEnv>): ParticipantRepository => {
    const services = resolve(c);
    if (!services) throw new AppError('not_found', 'Participant sessions need the database');
    return services.repository;
  };

  /** Ends the conversation when its time limit has passed; true if it did. */
  async function closeIfTimeIsUp(
    repo: ParticipantRepository,
    credential: SessionCredential,
    context: SessionContext,
  ) {
    if (context.request.status !== 'active') return false;
    const elapsed = (Date.now() - context.startedAt.getTime()) / 60_000;
    if (!timeLimitReached(context.definition, elapsed)) return false;
    await repo.finish(credential, 'time_limit');
    return true;
  }

  async function runJob(
    c: Context<AppEnv>,
    credential: SessionCredential,
    ai: ParticipantAi,
    jobId: string,
  ) {
    const repo = repository(c);
    const context = await repo.evaluatorContext(credential);
    if (context.report) return c.json(context.report);
    const evaluate = async (signal?: AbortSignal) => {
      const learnerTexts = context.transcript
        .filter((m) => m.role === 'learner')
        .map((m) => m.content);
      const query = evaluatorQuery(
        learnerTexts,
        context.definition.evaluation.criteria.map(
          (criterion) => `${criterion.label} ${criterion.description}`,
        ),
      );
      const knowledge = await repo.searchKnowledge(credential, 'evaluator', query).catch(() => []);
      const transcript = context.transcript.map((m) => ({ role: m.role, content: m.content }));
      return runEvaluation(
        ai.gateway,
        { id: context.request.versionId, definition: context.definition },
        transcript,
        {
          mode: ai.mode,
          knowledge: excerptsOf(knowledge),
          routing: {
            priority: 'evaluation',
            sessionKey: `session:${context.request.sessionId}`,
            requestKey: `job:${jobId}`,
            waitMs: 3000,
            ...(signal ? { signal } : {}),
          },
        },
      );
    };
    if (!ai.coordinator) {
      const report = await evaluate();
      await repo.recordReport(credential, report);
      return c.json(report);
    }
    const { claimed, job } = await ai.coordinator.jobClaim(jobId, JOB_LEASE_MS);
    if (!job) throw new AppError('not_found', 'Evaluation not found');
    if (!claimed) {
      if (job.status === 'done') return c.json(job.result as EvaluationResponse);
      if (job.status === 'failed')
        throw new AppError('ai_unavailable', 'The feedback could not be prepared');
      return c.json<EvaluationJobStatus>({ status: 'running', retryAfterMs: 3000 }, 202);
    }
    try {
      const report = await evaluate(c.req.raw.signal);
      await repo.recordReport(credential, report);
      await ai.coordinator.jobFinish(jobId, { result: report });
      return c.json(report);
    } catch (error) {
      if (
        error instanceof GatewayUnavailableError &&
        (error.reason === 'capacity' || error.reason === 'queue_full')
      ) {
        await ai.coordinator.jobRelease(jobId);
        const retryAfterMs = Math.min(30_000, Math.max(2000, error.retryAfterMs ?? 5000));
        return c.json<EvaluationJobStatus>({ status: 'queued', retryAfterMs }, 202);
      }
      await ai.coordinator.jobFinish(jobId, {
        error:
          error instanceof GatewayUnavailableError && error.reason === 'kill_switch'
            ? 'ai_paused'
            : 'ai_unavailable',
      });
      throw error;
    }
  }

  return new Hono<AppEnv>()
    .get('/links/:token', async (c) => {
      const token = LinkTokenSchema.safeParse(c.req.param('token'));
      if (!token.success) throw new AppError('not_found', 'This link is not valid');
      return c.json(await repository(c).preview(token.data, readCredential(c)));
    })
    .post('/links/:token/sessions', async (c) => {
      requireSameSite(c);
      const token = LinkTokenSchema.safeParse(c.req.param('token'));
      if (!token.success) throw new AppError('not_found', 'This link is not valid');
      const body = await readJson(c, StartSessionRequestSchema);
      const repo = repository(c);
      const secret = await newToken();
      const started = await repo.start(token.data, body.alias || undefined, secret.hash);
      const credential = { sessionId: started.sessionId, token: secret.token };
      writeCredential(c, credential, started.expiresAt);
      return c.json(
        view(await repo.load(credential), 'none', c.get('config').mode !== 'live'),
        201,
      );
    })
    .get('/session', async (c) => {
      const credential = requireCredential(c);
      const repo = repository(c);
      let context = await repo.load(credential);
      if (await closeIfTimeIsUp(repo, credential, context)) context = await repo.load(credential);
      return c.json(view(context, 'none', c.get('config').mode !== 'live'));
    })
    .post('/session/turns', async (c) => {
      requireSameSite(c);
      const credential = requireCredential(c);
      const requestKey = c.req.header('idempotency-key')?.trim() ?? '';
      if (!KEY.test(requestKey))
        throw new AppError('validation_failed', 'An idempotency key is required');
      const body = await readJson(c, ParticipantTurnRequestSchema);
      const repo = repository(c);

      const { context, existing } = await repo.loadForTurn(credential, requestKey);
      const result = (
        stored: NonNullable<Awaited<ReturnType<ParticipantRepository['storedExchange']>>>,
        extra: {
          learnerTurns: number;
          replayed: boolean;
          completion: ParticipantTurnResult['completion'];
          characterState: ParticipantTurnResult['characterState'];
        },
      ): ParticipantTurnResult => ({
        learner: stored.learner,
        reply: stored.reply,
        learnerTurns: extra.learnerTurns,
        turnsRemaining: Math.max(0, context.simulation.maxTurns - extra.learnerTurns),
        characterState: extra.characterState,
        completion: extra.completion,
        generation: stored.generation ?? {
          mode: 'demo',
          provider: 'mock',
          model: 'unknown',
          simulated: true,
        },
        replayed: extra.replayed,
      });

      // A retry of a request that already produced a reply returns that reply.
      if (existing) {
        const replay = result(existing, {
          learnerTurns: context.transcript.filter((m) => m.role === 'learner').length,
          replayed: true,
          completion: context.completion,
          characterState: characterStateOf(context.state ?? initialState(context.definition)),
        });
        return c.req.header('accept')?.includes('text/event-stream')
          ? streamSSE(c, async (stream) => {
              await stream.writeSSE({
                data: JSON.stringify({ type: 'done', result: replay } satisfies TurnStreamEvent),
              });
            })
          : c.json(replay);
      }
      if (await closeIfTimeIsUp(repo, credential, context)) {
        throw new AppError('conflict', 'The time for this conversation is up');
      }
      if (context.request.status !== 'active')
        throw new AppError('conflict', 'This conversation has ended');

      const lastCharacter = context.transcript.findLast((m) => m.role === 'character')?.content;
      const knowledge = context.definition.knowledge.character.length
        ? await repo
            .searchKnowledge(credential, 'character', characterQuery(body.message, lastCharacter))
            .catch((error: unknown) => {
              console.warn(
                JSON.stringify({
                  event: 'knowledge_unavailable',
                  audience: 'character',
                  code: error instanceof AppError ? error.code : 'error',
                }),
              );
              return [];
            })
        : [];
      const ai = resolveAi(c, context.definition);
      const elapsedMinutes = (Date.now() - context.startedAt.getTime()) / 60_000;
      const budget = `workshop:${context.workshopId ?? `org-${context.request.organizationId}`}`;

      const run = async (onDelta?: (text: string) => void, onReset?: () => void) => {
        const turn = await generateTurn(
          ai.gateway,
          { id: context.request.versionId, definition: context.definition },
          {
            history: context.transcript.map((m) => ({ role: m.role, content: m.content })),
            message: body.message,
            state: reconcileState(context.definition, context.state ?? undefined),
            elapsedMinutes,
          },
          {
            mode: ai.mode,
            affinityKey: `roleplay:session:${context.request.sessionId}`,
            knowledge: excerptsOf(knowledge),
            routing: {
              priority: 'dialogue',
              sessionKey: `session:${context.request.sessionId}`,
              budgetKeys: [budget],
              requestKey: `turn:${context.request.sessionId}:${requestKey}`,
              // Deliberately no client signal: a turn whose connection drops still completes
              // and is stored, so the retry with the same key returns it (resume after an
              // interruption) instead of generating a second reply.
            },
            ...(onDelta ? { onDelta } : {}),
            ...(onReset ? { onReset } : {}),
          },
        );
        const stored = await repo.recordTurn(credential, {
          requestKey,
          learner: normalizeLearnerText(body.message),
          reply: turn.reply,
          generation: turn.generation,
          state: turn.state,
          completion: turn.completion,
        });
        return result(stored.exchange, {
          learnerTurns: stored.learnerTurns,
          replayed: stored.replayed,
          completion: stored.replayed ? context.completion : turn.completion,
          characterState: turn.characterState,
        });
      };

      /** Keeps the turn running to completion even if the participant's connection drops. */
      const keepAlive = <T>(work: Promise<T>): Promise<T> => {
        try {
          c.executionCtx.waitUntil(work.then(() => undefined).catch(() => undefined));
        } catch {
          // Outside the Workers runtime (tests): nothing to register.
        }
        return work;
      };

      if (!c.req.header('accept')?.includes('text/event-stream')) {
        return c.json(await keepAlive(run()));
      }

      return streamSSE(c, async (stream) => {
        // Writes after a disconnect are dropped; the turn itself carries on (see keepAlive).
        const send = (event: TurnStreamEvent) =>
          stream.writeSSE({ data: JSON.stringify(event) }).catch(() => undefined);
        try {
          const done = await keepAlive(
            run(
              (text) => void send({ type: 'delta', text }),
              () => void send({ type: 'reset' }),
            ),
          );
          await send({ type: 'done', result: done });
        } catch (error) {
          if (error instanceof GatewayUnavailableError) {
            const busy = ['capacity', 'queue_full', 'budget_exhausted'].includes(error.reason);
            await send(
              busy
                ? { type: 'waiting', retryAfterMs: error.retryAfterMs ?? 5000 }
                : {
                    type: 'error',
                    code: error.reason === 'kill_switch' ? 'ai_paused' : 'ai_unavailable',
                    retryAfterMs: error.retryAfterMs ?? null,
                  },
            );
            return;
          }
          const code = error instanceof AppError ? error.code : 'internal_error';
          if (!(error instanceof AppError))
            console.error(JSON.stringify({ event: 'turn_stream_failed' }));
          await send({ type: 'error', code, retryAfterMs: null });
        }
      });
    })
    .post('/session/end', async (c) => {
      requireSameSite(c);
      const credential = requireCredential(c);
      const repo = repository(c);
      await repo.finish(credential, 'participant');
      return c.json(view(await repo.load(credential), 'none', c.get('config').mode !== 'live'));
    })
    .post('/session/restart', async (c) => {
      requireSameSite(c);
      const credential = requireCredential(c);
      const repo = repository(c);
      const secret = await newToken();
      const restarted = await repo.restart(credential, secret.hash);
      const next = { sessionId: restarted.sessionId, token: secret.token };
      writeCredential(c, next, restarted.expiresAt);
      return c.json(view(await repo.load(next), 'none', c.get('config').mode !== 'live'), 201);
    })
    .post('/session/evaluation', async (c) => {
      requireSameSite(c);
      const credential = requireCredential(c);
      const repo = repository(c);
      const context = await repo.load(credential);
      if (context.report) return c.json(context.report);
      if (context.request.status === 'active')
        throw new AppError('conflict', 'End the conversation first');
      if (!context.transcript.some((m) => m.role === 'learner')) {
        throw new AppError('conflict', 'There is nothing to give feedback on');
      }
      const ai = resolveAi(c, context.definition);
      const jobId = `participant:${context.request.sessionId}`;
      if (ai.coordinator)
        await ai.coordinator.jobSubmit(jobId, 'evaluation', {
          sessionId: context.request.sessionId,
        });
      return runJob(c, credential, ai, jobId);
    })
    .post('/session/forget', (c) => {
      // Lets a shared device drop the session cookie; the session itself stays as a record.
      requireSameSite(c);
      deleteCookie(c, SESSION_COOKIE, { path: '/api' });
      return c.body(null, 204);
    });
}
