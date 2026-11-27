import { Hono } from 'hono';
import {
  RehearsalEvaluationRequestSchema,
  RehearsalTurnRequestSchema,
  rehearsalIssues,
} from '@ngg/shared';
import type { SimulationDefinition } from '@ngg/shared';
import { rehearsalGateway } from '../demo/rehearsal';
import { runEvaluation } from '../engines/evaluation';
import { runTurn } from '../engines/roleplay';
import { AppError } from '../http/errors';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';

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

/**
 * Rehearsal of an unsaved draft with the deterministic mock provider. Output is always
 * labelled simulated. Nothing is stored and nothing reaches an external provider.
 */
export function rehearsalRoutes() {
  return new Hono<AppEnv>()
    .post('/turns', async (c) => {
      const body = await readJson(c, RehearsalTurnRequestSchema);
      const definition = ready(body.definition);
      return c.json(
        await runTurn(
          rehearsalGateway(definition),
          { id: 'rehearsal', definition },
          { history: body.history, message: body.message },
          { mode: 'demo' },
        ),
      );
    })
    .post('/evaluation', async (c) => {
      const body = await readJson(c, RehearsalEvaluationRequestSchema);
      const definition = ready(body.definition);
      return c.json(
        await runEvaluation(
          rehearsalGateway(definition),
          { id: 'rehearsal', definition },
          body.transcript,
          { mode: 'demo' },
        ),
      );
    });
}
