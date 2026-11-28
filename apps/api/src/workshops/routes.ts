import { Hono } from 'hono';
import { mayReceiveParticipantText } from '../ai/catalog';
import type { Context } from 'hono';
import {
  CapacityRequestSchema,
  CreateWorkshopLinkRequestSchema,
  CreateWorkshopRequestSchema,
  WorkshopConfigSchema,
  WorkshopControlSchema,
} from '@ngg/shared';
import type {
  CapacityEstimate,
  CapacityRequest,
  CreatedWorkshopLink,
  EvaluationProcessResult,
  ProviderHealth,
  Workshop,
  WorkshopDashboard,
  WorkshopList,
  WorkshopVersionList,
} from '@ngg/shared';
import type { CoordinatorStatus } from '../ai/coordinator/core';
import type { AiServices } from '../ai/services';
import { modelsFor } from '../ai/settings';
import type { ModelProfile } from '../ai/settings';
import type { CreatorSessions } from '../auth/session';
import { AppError } from '../http/errors';
import { requireSameSite } from '../http/same-site';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';
import { workshopBudgetKey } from '../participant/repository';
import { evaluateAsCreator } from '../studio/creator-evaluation';
import type { KnowledgeResolver, LiveResolver } from '../studio/rehearsal-routes';
import type { ResultsRepository } from '../studio/results';
import { estimateCapacity } from './capacity';
import type { WorkshopRepository } from './repository';

export interface WorkshopServices {
  sessions: CreatorSessions;
  workshops: WorkshopRepository;
  results: ResultsRepository;
}

export interface WorkshopDependencies {
  resolve: (c: Context<AppEnv>) => WorkshopServices | null;
  resolveAi: (c: Context<AppEnv>) => AiServices;
  resolveLive: LiveResolver;
  resolveKnowledge: KnowledgeResolver;
}

/** At most this many sessions are looked at per processing step (failed ones are skipped). */
const PROCESS_CANDIDATES = 10;
/** A failure rate above this marks a model as degraded on the dashboard. */
const DEGRADED_FAILURE_RATE = 0.2;

function providerHealth(
  status: CoordinatorStatus,
  models: readonly ModelProfile[],
): ProviderHealth[] {
  const labels = new Map(models.map((m) => [m.key, m.label ?? m.model]));
  return status.models
    .filter((m) => labels.has(m.modelKey))
    .map((m) => {
      const health: ProviderHealth['health'] =
        m.circuit === 'open'
          ? 'circuit_open'
          : (m.cooldownUntil ?? 0) > status.now
            ? 'cooling_down'
            : m.circuit === 'half_open' || (m.lastHour.failureRate ?? 0) >= DEGRADED_FAILURE_RATE
              ? 'degraded'
              : 'ok';
      return {
        modelKey: m.modelKey,
        provider: m.provider,
        label: labels.get(m.modelKey) ?? m.modelKey,
        health,
        latencyP50Ms: m.latencyP50Ms,
        latencyP95Ms: m.latencyP95Ms,
        failureRate: m.lastHour.failureRate,
        inFlight: m.inFlight,
        minuteRequestsRemaining: m.estimatedRemaining.minuteRequests,
        dayRequestsRemaining: m.estimatedRemaining.dayRequests,
      };
    });
}

/**
 * Workshop Mode for facilitators (`/api/studio/workshops`): configuration, capacity estimates,
 * the participant link, the live dashboard, admission and evaluation controls, and
 * facilitator-driven evaluation processing. Organisation administrators and creators change
 * workshops (the database checks the role on every write); viewers of the organisation may
 * read the register and the dashboard (policy `workshops_read`). Writes are same-site only.
 */
export function workshopRoutes(deps: WorkshopDependencies) {
  const services = (c: Context<AppEnv>): WorkshopServices => {
    const found = deps.resolve(c);
    if (!found) throw new AppError('not_implemented', 'Workshops need the database');
    return found;
  };
  const user = async (c: Context<AppEnv>) => {
    const id = (await services(c).sessions.authenticate(c)).id;
    c.set('userId', id);
    return id;
  };
  const write = async (c: Context<AppEnv>) => {
    requireSameSite(c);
    return user(c);
  };
  const repo = (c: Context<AppEnv>) => services(c).workshops;
  const coordinatorStatus = async (ai: AiServices) =>
    ai.coordinator ? await ai.coordinator.status().catch(() => null) : null;

  const appOrigin = (c: Context<AppEnv>) => {
    const origin = c.req.header('origin');
    const own = new URL(c.req.url).origin;
    return origin && (origin === own || c.get('config').corsAllowedOrigins.includes(origin))
      ? origin
      : own;
  };

  async function estimate(
    c: Context<AppEnv>,
    userId: string,
    request: CapacityRequest,
  ): Promise<CapacityEstimate> {
    const ai = deps.resolveAi(c);
    if (!ai.settings) throw new AppError('ai_unavailable', 'The AI settings are not valid');
    const live = c.get('config').mode === 'live';
    const inputs = await repo(c).capacityInputs(userId, request.versionId);
    // Demo mode plans against the configured models (flagged `demo_mode` in the result).
    // Participants' text goes only to providers that neither train on nor review it, so the
    // estimate counts only those (mayReceiveParticipantText).
    const models = (
      live
        ? ai.models
        : [
            ...new Map(
              [...modelsFor(ai.settings, 'roleplay'), ...modelsFor(ai.settings, 'evaluation')].map(
                (m) => [m.key, m],
              ),
            ).values(),
          ]
    ).filter((m) => mayReceiveParticipantText(m.provider));
    return estimateCapacity({
      request,
      character: inputs.character,
      evaluator: inputs.evaluator,
      settings: ai.settings,
      models,
      coordinator: await coordinatorStatus(ai),
      database: inputs.database,
      live,
      now: new Date(),
    });
  }

  const capacityRequestOf = (w: Workshop): CapacityRequest => ({
    versionId: w.versionId,
    expectedParticipants: w.expectedParticipants,
    maxSimultaneous: w.maxSimultaneous,
    expectedDurationMinutes: w.expectedDurationMinutes,
    maxTurns: w.maxTurns,
    evaluationTiming: w.evaluationTiming,
    requestBudget: w.requestBudget,
  });

  return new Hono<AppEnv>()
    .get('/versions', async (c) => {
      const userId = await user(c);
      return c.json<WorkshopVersionList>({ versions: await repo(c).versions(userId) });
    })
    .get('/', async (c) => {
      const userId = await user(c);
      return c.json<WorkshopList>({ workshops: await repo(c).list(userId) });
    })
    .post('/', async (c) => {
      const userId = await write(c);
      const body = await readJson(c, CreateWorkshopRequestSchema);
      return c.json<Workshop>(await repo(c).create(userId, body.organizationId, body.config), 201);
    })
    .post('/estimate', async (c) => {
      const userId = await write(c);
      const body = await readJson(c, CapacityRequestSchema);
      return c.json(await estimate(c, userId, body));
    })
    .get('/:id', async (c) => {
      const userId = await user(c);
      return c.json<Workshop>(await repo(c).get(userId, c.req.param('id')));
    })
    .put('/:id', async (c) => {
      const userId = await write(c);
      const body = await readJson(c, WorkshopConfigSchema);
      return c.json<Workshop>(await repo(c).update(userId, c.req.param('id'), body));
    })
    .get('/:id/estimate', async (c) => {
      const userId = await user(c);
      const workshop = await repo(c).get(userId, c.req.param('id'));
      return c.json(await estimate(c, userId, capacityRequestOf(workshop)));
    })
    .post('/:id/link', async (c) => {
      const userId = await write(c);
      const options = await readJson(c, CreateWorkshopLinkRequestSchema);
      const created = await repo(c).createLink(userId, c.req.param('id'), appOrigin(c), options);
      console.warn(
        JSON.stringify({ event: 'workshop_link_created', requestId: c.get('requestId') }),
      );
      return c.json<CreatedWorkshopLink>(created, 201);
    })
    .post('/:id/controls', async (c) => {
      const userId = await write(c);
      const control = await readJson(c, WorkshopControlSchema);
      const id = c.req.param('id');
      let minimumBudget: number | undefined;
      if (control.action === 'set_budget') {
        // Never below what is used or still needed by conversations in progress.
        const counts = await repo(c).counts(userId, id);
        const status = await coordinatorStatus(deps.resolveAi(c));
        const used = status?.totals.find((t) => t.key === workshopBudgetKey(id))?.count ?? 0;
        minimumBudget = used + counts.committedRequests;
      }
      const result = await repo(c).control(userId, id, control, minimumBudget);
      console.warn(
        JSON.stringify({
          event: 'workshop_control',
          requestId: c.get('requestId'),
          action: control.action,
          affected: result.affected,
        }),
      );
      return c.json<Workshop>(result.workshop);
    })
    .get('/:id/dashboard', async (c) => {
      const userId = await user(c);
      const id = c.req.param('id');
      const workshop = await repo(c).get(userId, id);
      const counts = await repo(c).counts(userId, id);
      const ai = deps.resolveAi(c);
      const status = await coordinatorStatus(ai);
      return c.json<WorkshopDashboard>({
        generatedAt: new Date().toISOString(),
        workshop,
        admission: {
          state: counts.state,
          freeSlots: Math.max(0, workshop.maxSimultaneous - counts.active),
          admittedLastMinute: counts.admittedLastMinute,
        },
        participants: {
          waiting: counts.waiting,
          active: counts.active,
          completed: counts.completed,
          admitted: counts.admitted,
        },
        evaluations: {
          ready: counts.evaluationsReady,
          pending: counts.evaluationsPending,
          cancelled: counts.evaluationsCancelled,
        },
        service: status
          ? {
              queue: {
                dialogue: status.queue.dialogue,
                evaluation: status.queue.evaluation,
                other: status.queue.recovery + status.queue.admin,
              },
              providers: providerHealth(status, ai.models),
              dayRequestsRemaining: Math.max(
                0,
                status.global.requestsPerDay - status.global.dayRequests,
              ),
              killSwitch: status.killSwitch.effective,
            }
          : null,
        budget: {
          used: status
            ? (status.totals.find((t) => t.key === workshopBudgetKey(id))?.count ?? 0)
            : null,
          limit: workshop.requestBudget,
          committed: counts.committedRequests,
        },
      });
    })
    .post('/:id/evaluations/process', async (c) => {
      // One step of facilitator-driven processing. The facilitator's page repeats it while it
      // is open; nothing runs in the background, and an interrupted step is taken over through
      // the job lease. Each session uses the participant's own job, so nothing runs twice.
      const userId = await write(c);
      const id = c.req.param('id');
      const workshop = await repo(c).get(userId, id);
      if (workshop.evaluationsPaused) {
        throw new AppError('conflict', 'Evaluations are deferred; resume them first');
      }
      const live = await deps.resolveLive(c);
      if (!live && c.get('config').mode === 'live') {
        throw new AppError('ai_unavailable', 'Live AI is not available');
      }
      const evaluationDeps = {
        results: services(c).results,
        live,
        knowledge: await deps.resolveKnowledge(c),
        mode: c.get('config').mode,
      };
      const retry = c.req.query('retry') === '1';
      let processed = 0;
      let failed = 0;
      let waitMs: number | null = null;
      for (const sessionId of await repo(c).pendingSessions(userId, id, PROCESS_CANDIDATES)) {
        try {
          const outcome = await evaluateAsCreator(evaluationDeps, userId, sessionId, { retry });
          if (outcome.kind === 'pending') {
            waitMs = outcome.retryAfterMs;
            break;
          }
          processed += 1;
          // One evaluation per step keeps each request short.
          break;
        } catch (error) {
          if (error instanceof AppError && error.code === 'ai_unavailable') {
            failed += 1;
            continue;
          }
          throw error;
        }
      }
      const pending = (await repo(c).counts(userId, id)).evaluationsPending;
      const retryAfterMs = waitMs !== null ? waitMs : processed > 0 && pending > failed ? 500 : 0;
      return c.json<EvaluationProcessResult>({ processed, failed, pending, retryAfterMs });
    });
}
