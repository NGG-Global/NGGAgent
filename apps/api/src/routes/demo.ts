import { Hono } from 'hono';
import { EvaluationRequestSchema, SlugSchema, TurnRequestSchema } from '@ngg/shared';
import type {
  PublicSimulation,
  Simulation,
  SimulationSummary,
  StudioSimulationSummary,
} from '@ngg/shared';
import type { AIGateway } from '../ai/gateway';
import { runEvaluation } from '../engines/evaluation';
import { runTurn } from '../engines/roleplay';
import { AppError } from '../http/errors';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';

export interface DemoDependencies {
  gateway: AIGateway;
  simulations: readonly Simulation[];
}

/** Learner-safe projection: hidden persona fields and evaluator instructions are dropped. */
export function toPublicSimulation(simulation: Simulation): PublicSimulation {
  return {
    id: simulation.id,
    category: simulation.category,
    locale: simulation.locale,
    title: simulation.title,
    summary: simulation.summary,
    estimatedMinutes: simulation.estimatedMinutes,
    character: {
      name: simulation.persona.name,
      role: simulation.persona.role,
      openingLine: simulation.persona.openingLine,
    },
    learnerRole: simulation.scenario.learnerRole,
    learnerBriefing: simulation.scenario.learnerBriefing,
    objectives: [...simulation.scenario.objectives],
    maxTurns: simulation.scenario.maxTurns,
    criteria: simulation.rubric.criteria.map(({ id, label }) => ({ id, label })),
  };
}

function toStudioSummary(simulation: Simulation): StudioSimulationSummary {
  return {
    ...toSummary(simulation),
    reference: simulation.reference,
    version: simulation.version,
    clientName: simulation.clientName,
    updatedAt: simulation.updatedAt,
    maxTurns: simulation.scenario.maxTurns,
    criteriaCount: simulation.rubric.criteria.length,
    dataClassification: simulation.dataClassification,
  };
}

function toSummary(simulation: Simulation): SimulationSummary {
  const { id, status, category, locale, title, summary, estimatedMinutes } = simulation;
  return { id, status, category, locale, title, summary, estimatedMinutes };
}

/**
 * Demo routes run only on fictional fixtures and the deterministic mock provider.
 * They are separate from future live routes so demo behaviour can never be mistaken for real AI.
 */
export function demoRoutes({ gateway, simulations }: DemoDependencies) {
  const find = (rawId: string): Simulation => {
    const id = SlugSchema.safeParse(rawId);
    const simulation = id.success
      ? simulations.find((s) => s.id === id.data && s.status === 'published')
      : undefined;
    if (!simulation) throw new AppError('not_found', 'Simulation not found');
    return simulation;
  };

  return (
    new Hono<AppEnv>()
      .use('*', async (c, next) => {
        if (!c.get('config').demoRoutesEnabled) throw new AppError('not_found', 'Route not found');
        c.header('X-NGG-Demo-Mode', 'true');
        await next();
      })
      .get('/simulations', (c) =>
        c.json({ simulations: simulations.filter((s) => s.status === 'published').map(toSummary) }),
      )
      .get('/simulations/:id', (c) => c.json(toPublicSimulation(find(c.req.param('id')))))
      .post('/simulations/:id/turns', async (c) => {
        const simulation = find(c.req.param('id'));
        const body = await readJson(c, TurnRequestSchema);
        return c.json(await runTurn(gateway, simulation, body, { mode: 'demo' }));
      })
      // Creator (studio) view: every status, full authoring model including hidden fields.
      // Unauthenticated in demo mode only; role checks arrive with the identity phase.
      .get('/studio/simulations', (c) =>
        c.json({
          simulations: [...simulations]
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .map(toStudioSummary),
        }),
      )
      .get('/studio/simulations/:id', (c) => {
        const id = SlugSchema.safeParse(c.req.param('id'));
        const simulation = id.success ? simulations.find((s) => s.id === id.data) : undefined;
        if (!simulation) throw new AppError('not_found', 'Simulation not found');
        return c.json(simulation);
      })
      .post('/simulations/:id/evaluation', async (c) => {
        const simulation = find(c.req.param('id'));
        const body = await readJson(c, EvaluationRequestSchema);
        return c.json(await runEvaluation(gateway, simulation, body.transcript, { mode: 'demo' }));
      })
  );
}
