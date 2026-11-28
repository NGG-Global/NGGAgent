import { StateVariableKeySchema } from '@ngg/shared';
import type {
  CharacterState,
  EngineState,
  Locale,
  SessionOutcome,
  SimulationDefinition,
  StateVariableKey,
} from '@ngg/shared';
import type { TranscriptMessage } from '../engines/compiler';
import { detectInjectionSignals, normalizeLearnerText } from '../engines/guardrails';
import { detectSignals } from '../engines/signals';
import type { ConversationSignal } from '../engines/signals';
import {
  STATE_MARKER,
  applyProposal,
  characterStateOf,
  enabledKeys,
  initialState,
  usableStages,
} from '../engines/state';
import type { StateProposal, VariableValues } from '../engines/state';

/**
 * The deterministic mock's state line. Live models judge the exchange themselves; the mock
 * stands in with simple keyword signals so the demo exercises the real path (state line,
 * server validation, disclosure, memory, completion). Its output is always labelled simulated.
 */

const DELTAS: Record<ConversationSignal | 'none', VariableValues> = {
  blame: { trust: -10, resistance: 10, intensity: 10, openness: -5, cooperation: -5 },
  empathy: { trust: 8, resistance: -5, intensity: -8, openness: 8 },
  question: { trust: 3, openness: 6 },
  specificity: { resistance: -3, cooperation: 4 },
  'next-steps': { cooperation: 10, trust: 2 },
  // Vague messages with no signal at all meet a little more resistance.
  none: { resistance: 2 },
};

const NOTE: Record<Locale, string> = {
  he: 'הוצע צעד המשך בשיחה.',
  en: 'A next step was proposed in the conversation.',
};

export interface MockMeta {
  variables: VariableValues;
  keys: readonly StateVariableKey[];
  step: number;
  nextStage: string | null;
  mayEnd: boolean;
  flagged: boolean;
  language: Locale;
}

export interface MockTurn {
  proposal: StateProposal;
  /** The mood after this turn's changes, for choosing a scripted line. */
  stance: CharacterState;
}

export function mockTurn(meta: MockMeta, learnerText: string): MockTurn {
  const deltas: VariableValues = {};
  if (!meta.flagged) {
    const signals = detectSignals(learnerText);
    const active: (ConversationSignal | 'none')[] = signals.size > 0 ? [...signals] : ['none'];
    for (const signal of active) {
      for (const [key, value] of Object.entries(DELTAS[signal]) as [StateVariableKey, number][]) {
        if (meta.keys.includes(key)) deltas[key] = (deltas[key] ?? 0) + value;
      }
    }
    for (const key of Object.keys(deltas) as StateVariableKey[]) {
      deltas[key] = Math.max(-meta.step, Math.min(meta.step, deltas[key] ?? 0));
    }
  }
  const after: VariableValues = { ...meta.variables };
  for (const key of meta.keys) {
    after[key] = Math.max(0, Math.min(100, (after[key] ?? 50) + (deltas[key] ?? 0)));
  }
  const stance = characterStateOf({
    variables: after,
    disclosed: [],
    memory: [],
    memoryDropped: 0,
  });
  const reveal =
    meta.nextStage && ((after.openness ?? 0) >= 60 || (after.trust ?? 0) >= 65)
      ? meta.nextStage
      : null;
  let end: SessionOutcome | null = null;
  if (meta.mayEnd) {
    if ((after.trust ?? 0) >= 80 && (after.cooperation ?? 0) >= 70) end = 'agreement';
    else if ((after.intensity ?? 0) >= 95) end = 'breakdown';
  }
  const notes =
    !meta.flagged && detectSignals(learnerText).has('next-steps') ? [NOTE[meta.language]] : [];
  return { proposal: { deltas, reveal, notes, end }, stance };
}

export function stateLine(proposal: StateProposal): string {
  return `${STATE_MARKER} ${JSON.stringify({
    d: proposal.deltas,
    reveal: proposal.reveal ?? '',
    note: proposal.notes[0] ?? '',
    end: proposal.end ?? 'none',
  })}`;
}

/** Reads the engine's in-process hints (request metadata) for the mock. */
export function mockMetaFrom(
  metadata: Readonly<Record<string, string | number | boolean>> | undefined,
  language: Locale,
): MockMeta {
  const meta = metadata ?? {};
  let variables: VariableValues;
  try {
    variables = JSON.parse(String(meta.state ?? '{}')) as VariableValues;
  } catch {
    variables = {};
  }
  const keys = String(meta.keys ?? '')
    .split(',')
    .map((key) => StateVariableKeySchema.safeParse(key))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
  return {
    variables,
    keys,
    step: typeof meta.step === 'number' ? meta.step : 15,
    nextStage: typeof meta.nextStage === 'string' && meta.nextStage !== '' ? meta.nextStage : null,
    mayEnd: meta.mayEnd === true,
    flagged: meta.flagged === true,
    language,
  };
}

/**
 * The demo participant keeps only the transcript in the browser, so its state is rebuilt by
 * replaying the mock over the learner's earlier messages (deterministic, so always the same).
 * Never used with live models.
 */
export function replayDemoState(
  definition: SimulationDefinition,
  history: readonly TranscriptMessage[],
): EngineState {
  let state = initialState(definition);
  const keys = enabledKeys(definition);
  const { completion } = definition.dynamics;
  let turn = 0;
  for (const message of history) {
    if (message.role !== 'learner') continue;
    turn += 1;
    const text = normalizeLearnerText(message.content);
    const flagged = detectInjectionSignals(text).length > 0;
    const next = usableStages(definition).find((s) => !state.disclosed.includes(s.id));
    const { proposal } = mockTurn(
      {
        variables: state.variables,
        keys,
        step: definition.dynamics.maxStepPerTurn,
        nextStage: next?.id ?? null,
        mayEnd: completion.characterMayEnd && turn >= completion.minTurnsBeforeEnd,
        flagged,
        language: definition.character.language,
      },
      text,
    );
    state = applyProposal(definition, state, proposal, { turn, learnerTurns: turn, flagged }).state;
  }
  return state;
}
