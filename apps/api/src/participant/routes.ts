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
  AdmissionStatus,
  AppMode,
  EvaluationJobStatus,
  ParticipantSessionView,
  ParticipantTurnResult,
  SimulationDefinition,
  TurnStreamEvent,
} from '@ngg/shared';
import { GatewayUnavailableError } from '../ai/gateway';
import type { AIGateway, CoordinatorClient } from '../ai/gateway';
import { runEvaluation } from '../engines/evaluation';
import { advanceEvaluationJob, evaluationJobId } from '../evaluation/jobs';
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
import { newToken, sha256Hex } from '../studio/publishing';
import type {
  AdmissionResult,
  ParticipantRepository,
  SessionContext,
  SessionCredential,
} from './repository';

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
/**
 * The signed-in user, when the browser has a creator session (links that require sign-in).
 * Null when nobody is signed in; never throws for an anonymous participant.
 */
export type ParticipantIdentity = (c: Context<AppEnv>) => Promise<string | null>;

export type ParticipantAiResolver = (
  c: Context<AppEnv>,
  definition: SimulationDefinition,
) => ParticipantAi;

export const SESSION_COOKIE = 'ngg_participant';
/** A workshop waiting-room ticket: only its hash is stored, so the cookie alone holds it. */
export const TICKET_COOKIE = 'ngg_ticket';
const TICKET_HOURS = 24;
const KEY = /^[A-Za-z0-9-]{8,64}$/;
const TICKET = /^[A-Za-z0-9_-]{43}$/;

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

function readTicket(c: Context<AppEnv>): string | null {
  const value = getCookie(c, TICKET_COOKIE);
  return value && TICKET.test(value) ? value : null;
}

function writeTicket(c: Context<AppEnv>, ticket: string): void {
  setCookie(c, TICKET_COOKIE, ticket, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Strict',
    path: '/api',
    expires: new Date(Date.now() + TICKET_HOURS * 3_600_000),
  });
}

/**
 * How soon the waiting page asks again. Well inside the 90 seconds after which an absent
 * participant stops counting as ahead in the queue; slower when nothing can move soon.
 */
function admissionStatus(
  result: Exclude<AdmissionResult, { status: 'admitted' }>,
): AdmissionStatus {
  switch (result.status) {
    case 'waiting':
      return {
        status: 'waiting',
        position: result.position,
        retryAfterMs: Math.min(20_000, 4_000 + result.position * 250),
      };
    case 'paused':
    case 'not_started':
      return { status: result.status, position: result.position, retryAfterMs: 20_000 };
    case 'full':
      return { status: 'full', position: null, retryAfterMs: 30_000 };
    case 'closed':
      return { status: 'closed', position: null, retryAfterMs: 0 };
  }
}

/** An organisation logo: an image type from the database's allowlist, never sniffed. */
function logoResponse(c: Context<AppEnv>, logo: { bytes: Uint8Array; mime: string } | null) {
  if (!logo) throw new AppError('not_found', 'No logo');
  return c.body(new Uint8Array(logo.bytes), 200, {
    'Content-Type': logo.mime,
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    // The address changes with the logo (?v=), so the browser may keep it: each participant
    // page then reads the logo from the database once a day at most, not on every view.
    'Cache-Control': 'private, max-age=86400',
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
    canRestart: context.restartsLeft > 0 && !context.removed,
    simulated,
    branding: context.branding,
    removed: context.removed,
  };
}

/**
 * Participant sessions (`/api/links/*`, `/api/session/*`): link preview and start, resume,
 * turns (streamed when the browser asks for it), explicit completion, restart and the
 * feedback report. Requires the database; demo mode keeps the scripted demo under /api/demo.
 */
export function participantRoutes(
  resolve: ParticipantResolver,
  resolveAi: ParticipantAiResolver,
  identify: ParticipantIdentity = () => Promise.resolve(null),
) {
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

  /** Advances the session's evaluation job: the report, "pending" (202) or a failure. */
  async function runJob(
    c: Context<AppEnv>,
    credential: SessionCredential,
    ai: ParticipantAi,
    retry: boolean,
  ) {
    const repo = repository(c);
    const context = await repo.evaluatorContext(credential);
    if (context.report) return c.json(context.report);
    // A workshop can hold feedback back (its evaluation timing or the facilitator's switches).
    // Nothing is queued with the coordinator until the gate opens.
    const gate = await repo.evaluationGate(credential);
    if (!gate.allowed && gate.reason !== 'immediate') {
      return c.json<EvaluationJobStatus>(
        {
          status: 'deferred',
          reason: gate.reason,
          retryAfterMs: gate.reason === 'cancelled' ? 0 : 30_000,
        },
        202,
      );
    }
    const jobId = evaluationJobId(context.request.sessionId);
    const evaluate = async () => {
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
          completion: context.completion,
          routing: {
            priority: 'evaluation',
            sessionKey: `session:${context.request.sessionId}`,
            requestKey: `job:${jobId}`,
            totalBudgets: context.workshopBudget ? [context.workshopBudget] : [],
            waitMs: 3000,
          },
        },
      );
    };
    if (!ai.coordinator) {
      const report = await evaluate();
      await repo.recordReport(credential, report);
      return c.json(report);
    }
    const outcome = await advanceEvaluationJob(ai.coordinator, jobId, () => evaluate(), {
      submit: { payload: { sessionId: context.request.sessionId } },
      retry,
    });
    if (outcome.kind === 'failed') {
      throw new AppError('ai_unavailable', 'The feedback could not be prepared');
    }
    if (outcome.kind === 'pending') {
      return c.json<EvaluationJobStatus>(
        { status: outcome.status, retryAfterMs: outcome.retryAfterMs },
        202,
      );
    }
    await repo.recordReport(credential, outcome.report);
    // The stored report is authoritative (the first one wins if two were ever produced).
    const stored = await repo.evaluatorContext(credential);
    return c.json(stored.report ?? outcome.report);
  }

  return new Hono<AppEnv>()
    .get('/links/:token', async (c) => {
      const token = LinkTokenSchema.safeParse(c.req.param('token'));
      if (!token.success) throw new AppError('not_found', 'This link is not valid');
      const signedIn = (await identify(c).catch(() => null)) !== null;
      return c.json(await repository(c).preview(token.data, readCredential(c), signedIn));
    })
    .get('/links/:token/logo', async (c) => {
      const token = LinkTokenSchema.safeParse(c.req.param('token'));
      if (!token.success) throw new AppError('not_found', 'This link is not valid');
      return logoResponse(c, await repository(c).logo(token.data));
    })
    .post('/links/:token/sessions', async (c) => {
      requireSameSite(c);
      const token = LinkTokenSchema.safeParse(c.req.param('token'));
      if (!token.success) throw new AppError('not_found', 'This link is not valid');
      const body = await readJson(c, StartSessionRequestSchema);
      const repo = repository(c);
      const secret = await newToken();
      const alias = body.alias || undefined;

      // Workshop links admit through the waiting room, first come first served. The ticket
      // cookie keeps the participant's place across reloads and reconnections.
      let ticket = readTicket(c);
      let ticketHash: string;
      if (ticket) {
        ticketHash = await sha256Hex(ticket);
      } else {
        const fresh = await newToken();
        ticket = fresh.token;
        ticketHash = fresh.hash;
      }
      // The verified user, for links that require sign-in (the database checks membership and
      // records the user only on such links; other participants stay anonymous).
      const userId = await identify(c).catch(() => null);
      const admission = await repo.enter({
        linkToken: token.data,
        ticketHash,
        sessionHash: secret.hash,
        alias,
        accessCode: body.accessCode || undefined,
        userId,
      });
      let started: { sessionId: string; expiresAt: Date };
      if (admission.status === 'admitted') {
        if (admission.workshop) writeTicket(c, ticket);
        started = admission;
      } else {
        if (admission.status !== 'closed') writeTicket(c, ticket);
        return c.json<AdmissionStatus>(admissionStatus(admission), 202);
      }
      const credential = { sessionId: started.sessionId, token: secret.token };
      writeCredential(c, credential, started.expiresAt);
      return c.json(
        view(await repo.load(credential), 'none', c.get('config').mode !== 'live'),
        201,
      );
    })
    .delete('/links/:token/queue', async (c) => {
      requireSameSite(c);
      const ticket = readTicket(c);
      if (ticket) await repository(c).leaveQueue(await sha256Hex(ticket));
      deleteCookie(c, TICKET_COOKIE, { path: '/api' });
      return c.body(null, 204);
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
              totalBudgets: context.workshopBudget ? [context.workshopBudget] : [],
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
      return runJob(c, credential, ai, c.req.query('retry') === '1');
    })
    .get('/session/logo', async (c) => {
      const credential = requireCredential(c);
      return logoResponse(c, await repository(c).sessionLogo(credential));
    })
    .delete('/session', async (c) => {
      // The participant deletes their conversation and its feedback. The cookies go too.
      requireSameSite(c);
      const credential = requireCredential(c);
      await repository(c).deleteSession(credential);
      deleteCookie(c, SESSION_COOKIE, { path: '/api' });
      deleteCookie(c, TICKET_COOKIE, { path: '/api' });
      console.warn(JSON.stringify({ event: 'session_deleted_by_participant' }));
      return c.body(null, 204);
    })
    .post('/session/forget', (c) => {
      // Lets a shared device drop the session cookie; the session itself stays as a record.
      requireSameSite(c);
      deleteCookie(c, SESSION_COOKIE, { path: '/api' });
      deleteCookie(c, TICKET_COOKIE, { path: '/api' });
      return c.body(null, 204);
    });
}
