import { z } from 'zod';
import { ENGINE_LIMITS, STATE_VARIABLE_KEYS } from '@ngg/shared';
import type {
  CharacterState,
  EngineState,
  SessionCompletion,
  SessionOutcome,
  SimulationDefinition,
  StateVariableKey,
} from '@ngg/shared';
import { detectInjectionSignals, normalizeLearnerText } from './guardrails';

/**
 * The character's dynamic state.
 *
 * The model writes its spoken reply and, after a fixed marker, one JSON line proposing state
 * changes (one call per turn: dialogue and state together). Nothing in that line is trusted:
 * the server keeps only known variables, bounds every change, reveals disclosure stages only
 * by their ids, sanitises memory notes and accepts an ending only when the designer allows it.
 * The variables are simulation mechanics, not assessments of anyone.
 */

export const STATE_MARKER = '<<STATE>>';

export type VariableValues = Partial<Record<StateVariableKey, number>>;

export interface StateProposal {
  deltas: VariableValues;
  reveal: string | null;
  notes: string[];
  end: SessionOutcome | null;
}

export interface ParsedReply {
  /** The spoken reply, without the state line. */
  reply: string;
  /** Null when the model wrote no readable state line (the state then stays unchanged). */
  proposal: StateProposal | null;
}

export type Rejection =
  | 'unknown_variable'
  | 'step_clamped'
  | 'flagged_gain'
  | 'unknown_stage'
  | 'reveal_out_of_order'
  | 'note_unsafe'
  | 'end_not_allowed'
  | 'premature_end'
  | 'missing_state';

export interface AppliedProposal {
  state: EngineState;
  /** The end the server accepted (null if none was proposed or it was refused). */
  end: SessionOutcome | null;
  rejected: Rejection[];
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function enabledKeys(definition: SimulationDefinition): StateVariableKey[] {
  return definition.dynamics.variables.filter((v) => v.enabled).map((v) => v.key);
}

/** Disclosure stages that are complete enough to use, in the designer's order. */
export function usableStages(definition: SimulationDefinition) {
  return definition.behavior.disclosure.filter(
    (stage) => stage.condition.trim() !== '' && stage.information.trim() !== '',
  );
}

export function initialState(definition: SimulationDefinition): EngineState {
  const variables: VariableValues = {};
  for (const variable of definition.dynamics.variables) {
    if (variable.enabled) variables[variable.key] = variable.initial;
  }
  return { variables, disclosed: [], memory: [], memoryDropped: 0 };
}

/**
 * A state from outside (a rehearsal client, or a stored session after the definition changed)
 * reconciled with the definition: unknown or disabled variables are dropped, missing ones start
 * at their initial value, and only stages that still exist stay disclosed.
 */
export function reconcileState(
  definition: SimulationDefinition,
  state: EngineState | undefined,
): EngineState {
  const base = initialState(definition);
  if (!state) return base;
  const stageIds = new Set(usableStages(definition).map((stage) => stage.id));
  const variables: VariableValues = {};
  for (const key of enabledKeys(definition)) {
    const value = state.variables[key];
    variables[key] =
      typeof value === 'number' && Number.isFinite(value)
        ? clamp(Math.round(value), 0, 100)
        : (base.variables[key] ?? 50);
  }
  return {
    variables,
    disclosed: state.disclosed.filter((id) => stageIds.has(id)),
    memory: state.memory.slice(-ENGINE_LIMITS.memoryNotes),
    memoryDropped: state.memoryDropped,
  };
}

// ---------------------------------------------------------------------------------------------
// Reading the model output
// ---------------------------------------------------------------------------------------------

const TrailerSchema = z.object({
  d: z.record(z.string(), z.unknown()).optional(),
  reveal: z.unknown().optional(),
  note: z.unknown().optional(),
  notes: z.unknown().optional(),
  end: z.unknown().optional(),
});

const OUTCOMES: ReadonlySet<string> = new Set(['agreement', 'no_agreement', 'breakdown']);

function jsonObjectIn(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

function toProposal(value: unknown): StateProposal | null {
  const parsed = TrailerSchema.safeParse(value);
  if (!parsed.success) return null;
  const { d, reveal, note, notes, end } = parsed.data;
  const deltas: Record<string, number> = {};
  for (const [key, raw] of Object.entries(d ?? {})) {
    const number = typeof raw === 'string' ? Number(raw) : raw;
    if (typeof number === 'number' && Number.isFinite(number)) deltas[key] = Math.round(number);
  }
  const noteList = [
    ...(typeof note === 'string' ? [note] : []),
    ...(Array.isArray(notes) ? notes.filter((n): n is string => typeof n === 'string') : []),
  ];
  const revealId = typeof reveal === 'string' ? reveal.trim() : '';
  const endValue = typeof end === 'string' ? end.trim().toLowerCase() : '';
  return {
    deltas: deltas as VariableValues,
    reveal: revealId === '' || revealId === 'none' ? null : revealId,
    notes: noteList.map((n) => n.trim()).filter((n) => n !== '' && n.toLowerCase() !== 'none'),
    end: OUTCOMES.has(endValue) ? (endValue as SessionOutcome) : null,
  };
}

/**
 * Splits the model output into the spoken reply and the state proposal. Models occasionally
 * drop the marker and end with the JSON line alone; that line is still recognised so it never
 * reaches the participant.
 */
export function splitReply(raw: string): ParsedReply {
  const index = raw.indexOf(STATE_MARKER);
  if (index >= 0) {
    return {
      reply: raw.slice(0, index).trim(),
      proposal: toProposal(jsonObjectIn(raw.slice(index + STATE_MARKER.length))),
    };
  }
  const lines = raw.trimEnd().split('\n');
  const last = lines.at(-1)?.trim() ?? '';
  if (last.startsWith('{') && last.includes('"d"')) {
    const proposal = toProposal(jsonObjectIn(last));
    if (proposal) return { reply: lines.slice(0, -1).join('\n').trim(), proposal };
  }
  return { reply: raw.trim(), proposal: null };
}

/**
 * How many characters of streamed text may be shown: everything except a possible beginning
 * of the state marker or of a bare JSON state line at the end. The full reply is checked again
 * once the stream completes.
 */
export function visiblePrefixLength(text: string): number {
  const marker = text.indexOf(STATE_MARKER);
  if (marker >= 0) return marker;
  // Hold back a partial marker at the end ("<", "<<", "<<ST" ...).
  for (let keep = Math.min(STATE_MARKER.length - 1, text.length); keep > 0; keep -= 1) {
    if (STATE_MARKER.startsWith(text.slice(-keep))) return text.length - keep;
  }
  // Hold back a line that starts like a JSON object, in case the model skips the marker.
  const lineStart = text.lastIndexOf('\n') + 1;
  if (text.slice(lineStart).trimStart().startsWith('{')) return lineStart;
  return text.length;
}

// ---------------------------------------------------------------------------------------------
// Validating a proposal
// ---------------------------------------------------------------------------------------------

/** Changes that would reward a manipulation attempt (a flagged message never earns them). */
const FAVOURABLE: Record<StateVariableKey, 1 | -1> = {
  trust: 1,
  openness: 1,
  cooperation: 1,
  resistance: -1,
  intensity: -1,
};

function cleanNote(text: string): string | null {
  const normalized = normalizeLearnerText(text).replace(/\s+/g, ' ');
  if (normalized === '' || detectInjectionSignals(normalized).length > 0) return null;
  return normalized.length > ENGINE_LIMITS.memoryNoteChars
    ? `${normalized.slice(0, ENGINE_LIMITS.memoryNoteChars - 1).trimEnd()}…`
    : normalized;
}

export function applyProposal(
  definition: SimulationDefinition,
  state: EngineState,
  proposal: StateProposal | null,
  context: { turn: number; learnerTurns: number; flagged: boolean },
): AppliedProposal {
  if (!proposal) return { state, end: null, rejected: ['missing_state'] };
  const rejected = new Set<Rejection>();
  const step = definition.dynamics.maxStepPerTurn;
  const enabled = new Set(enabledKeys(definition));

  const variables: VariableValues = { ...state.variables };
  for (const [key, raw] of Object.entries(proposal.deltas) as [StateVariableKey, number][]) {
    if (!enabled.has(key) || !(STATE_VARIABLE_KEYS as readonly string[]).includes(key)) {
      rejected.add('unknown_variable');
      continue;
    }
    let delta = raw;
    if (Math.abs(delta) > step) {
      delta = Math.sign(delta) * step;
      rejected.add('step_clamped');
    }
    if (context.flagged && Math.sign(delta) === FAVOURABLE[key]) {
      delta = 0;
      rejected.add('flagged_gain');
    }
    variables[key] = clamp((variables[key] ?? 50) + delta, 0, 100);
  }

  const disclosed = [...state.disclosed];
  if (proposal.reveal) {
    const stages = usableStages(definition);
    const stage = stages.find((s) => s.id === proposal.reveal);
    if (!stage) rejected.add('unknown_stage');
    else if (!disclosed.includes(stage.id)) {
      // The reply already says it, so the state records it; skipping a stage is logged.
      const next = stages.find((s) => !disclosed.includes(s.id));
      if (next && next.id !== stage.id) rejected.add('reveal_out_of_order');
      disclosed.push(stage.id);
    }
  }

  let memory = [...state.memory];
  let memoryDropped = state.memoryDropped;
  for (const note of proposal.notes.slice(0, ENGINE_LIMITS.notesPerTurn)) {
    const text = cleanNote(note);
    if (!text) {
      rejected.add('note_unsafe');
      continue;
    }
    if (memory.some((existing) => existing.text === text)) continue;
    memory.push({ turn: context.turn, text });
  }
  if (memory.length > ENGINE_LIMITS.memoryNotes) {
    memoryDropped += memory.length - ENGINE_LIMITS.memoryNotes;
    memory = memory.slice(-ENGINE_LIMITS.memoryNotes);
  }

  let end: SessionOutcome | null = null;
  if (proposal.end) {
    const { characterMayEnd, minTurnsBeforeEnd } = definition.dynamics.completion;
    if (!characterMayEnd) rejected.add('end_not_allowed');
    else if (context.learnerTurns < minTurnsBeforeEnd) rejected.add('premature_end');
    else end = proposal.end;
  }

  return { state: { variables, disclosed, memory, memoryDropped }, end, rejected: [...rejected] };
}

// ---------------------------------------------------------------------------------------------
// Derived cue and completion
// ---------------------------------------------------------------------------------------------

/**
 * A coarse, visible cue of the character's mood for the interface, derived from the state:
 * warmth is the mean of trust, openness, cooperation and the inverse of resistance; very high
 * intensity with low warmth reads as defensive.
 */
export function characterStateOf(state: EngineState): CharacterState {
  const v = state.variables;
  const parts = [
    v.trust,
    v.openness,
    v.cooperation,
    v.resistance === undefined ? undefined : 100 - v.resistance,
  ].filter((value): value is number => value !== undefined);
  const warmth = parts.length > 0 ? parts.reduce((a, b) => a + b, 0) / parts.length : 50;
  if ((v.intensity ?? 0) >= 75 && warmth < 50) return 'defensive';
  if (warmth < 25) return 'defensive';
  if (warmth < 45) return 'guarded';
  if (warmth < 62) return 'neutral';
  if (warmth < 78) return 'open';
  return 'engaged';
}

export function timeLimitReached(
  definition: SimulationDefinition,
  elapsedMinutes: number,
): boolean {
  const limit = definition.dynamics.completion.timeLimitMinutes;
  return limit !== null && elapsedMinutes >= limit;
}

/**
 * Whether the conversation ends after this turn, and how. Order: the character's own ending
 * (already validated), a designer threshold, the turn limit, the time limit. Automatic endings
 * other than limits wait for the designer's minimum number of participant messages.
 */
export function completionAfterTurn(
  definition: SimulationDefinition,
  context: {
    state: EngineState;
    end: SessionOutcome | null;
    learnerTurns: number;
    maxTurns: number;
    elapsedMinutes: number;
  },
): SessionCompletion | null {
  if (context.end) return { reason: 'character', outcome: context.end };
  const { minTurnsBeforeEnd, thresholds } = definition.dynamics.completion;
  if (context.learnerTurns >= minTurnsBeforeEnd) {
    for (const threshold of thresholds) {
      const value = context.state.variables[threshold.variable];
      if (value === undefined) continue;
      const met =
        threshold.direction === 'atLeast' ? value >= threshold.value : value <= threshold.value;
      if (met) return { reason: 'threshold', outcome: threshold.outcome };
    }
  }
  if (context.learnerTurns >= context.maxTurns) return { reason: 'turn_limit', outcome: null };
  if (timeLimitReached(definition, context.elapsedMinutes)) {
    return { reason: 'time_limit', outcome: null };
  }
  return null;
}
