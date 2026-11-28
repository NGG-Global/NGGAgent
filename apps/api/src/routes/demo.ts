import { Hono } from 'hono';
import { EvaluationRequestSchema, SlugSchema, TurnRequestSchema } from '@ngg/shared';
import type {
  PublicSimulation,
  Simulation,
  SimulationSummary,
  StudioSimulationRow,
} from '@ngg/shared';
import type { AIGateway } from '../ai/gateway';
import { DEMO_KNOWLEDGE_BASES } from '../demo/knowledge';
import { replayDemoState } from '../demo/mock-state';
import { definitionFromSimulation, runtimeFromSimulation } from '../demo/legacy';
import { runEvaluation } from '../engines/evaluation';
import { runTurn } from '../engines/roleplay';
import type { RuntimeSimulation } from '../engines/roleplay';
import { AppError } from '../http/errors';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';
import { rehearsalRoutes } from '../studio/rehearsal-routes';
import { TEMPLATES } from '../templates';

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

/** Register row for a built-in example. Examples are read-only: editing one creates a copy. */
export function exampleRow(simulation: Simulation): StudioSimulationRow {
  return {
    id: simulation.id,
    reference: simulation.reference,
    title: simulation.title,
    category: simulation.category,
    status: simulation.status,
    clientName: simulation.clientName,
    organizationId: null,
    organizationName: null,
    estimatedMinutes: simulation.estimatedMinutes,
    maxTurns: simulation.scenario.maxTurns,
    criteriaCount: simulation.rubric.criteria.length,
    revision: simulation.version,
    updatedAt: simulation.updatedAt,
    source: 'example',
    canEdit: false,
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
  const runtimes = new Map<string, RuntimeSimulation>(
    simulations.map((simulation) => [simulation.id, runtimeFromSimulation(simulation)]),
  );
  const byId = (rawId: string): Simulation | undefined => {
    const id = SlugSchema.safeParse(rawId);
    return id.success ? simulations.find((s) => s.id === id.data) : undefined;
  };
  const find = (rawId: string): Simulation => {
    const simulation = byId(rawId);
    if (!simulation || simulation.status !== 'published')
      throw new AppError('not_found', 'Simulation not found');
    return simulation;
  };
  const runtime = (simulation: Simulation): RuntimeSimulation =>
    runtimes.get(simulation.id) ?? runtimeFromSimulation(simulation);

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
        const run = runtime(simulation);
        // The browser keeps only the transcript; the mock's state is rebuilt from it.
        const state = replayDemoState(run.definition, body.history);
        return c.json(await runTurn(gateway, run, { ...body, state }, { mode: 'demo' }));
      })
      .post('/simulations/:id/evaluation', async (c) => {
        const simulation = find(c.req.param('id'));
        const body = await readJson(c, EvaluationRequestSchema);
        return c.json(
          await runEvaluation(gateway, runtime(simulation), body.transcript, { mode: 'demo' }),
        );
      })
      // Creator (studio) view in demo mode: built-in examples, templates and rehearsal.
      // Drafts created in demo mode are kept in the creator's browser, not on the server.
      .get('/studio/simulations', (c) =>
        c.json({
          simulations: [...simulations]
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .map(exampleRow),
        }),
      )
      .get('/studio/simulations/:id', (c) => {
        const simulation = byId(c.req.param('id'));
        if (!simulation) throw new AppError('not_found', 'Simulation not found');
        return c.json({
          simulation: exampleRow(simulation),
          definition: definitionFromSimulation(simulation),
        });
      })
      .get('/studio/templates', (c) => c.json({ templates: TEMPLATES }))
      .get('/studio/knowledge-bases', (c) => c.json({ knowledgeBases: DEMO_KNOWLEDGE_BASES }))
      .route('/studio/rehearsal', rehearsalRoutes())
  );
}
