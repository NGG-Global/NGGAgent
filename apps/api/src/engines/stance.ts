import type { CharacterState, ConversationMessage, SimulationDefinition } from '@ngg/shared';
import { detectSignals } from './signals';

export const STANCE_ORDER: readonly CharacterState[] = [
  'defensive',
  'guarded',
  'neutral',
  'open',
  'engaged',
];
export const INITIAL_STANCE: CharacterState = 'guarded';

/**
 * Where the character starts, from the designer's resistance and openness settings:
 * very resistant and closed starts defensive, very open and cooperative starts neutral,
 * and anything in between starts guarded.
 */
export function initialStance(behavior: SimulationDefinition['behavior']): CharacterState {
  if (behavior.resistance >= 4 && behavior.openness <= 2) return 'defensive';
  if (behavior.openness >= 4 && behavior.resistance <= 2) return 'neutral';
  return INITIAL_STANCE;
}

/**
 * Phase 1 heuristic stance tracker. Each learner message moves the character at most one
 * step: blame moves it down; acknowledgement or a genuine question moves it up.
 * Messages flagged as injection attempts never move the stance. It drives the stance shown
 * with the deterministic mock provider; it does not interpret the designer's behaviour
 * rules, which live models receive in the character prompt.
 */
export function stanceDelta(message: string, flagged: boolean): -1 | 0 | 1 {
  if (flagged) return 0;
  const signals = detectSignals(message);
  if (signals.has('blame')) return -1;
  if (signals.has('empathy') || signals.has('question')) return 1;
  return 0;
}

export function applyDelta(stance: CharacterState, delta: -1 | 0 | 1): CharacterState {
  const index = STANCE_ORDER.indexOf(stance);
  const next = Math.min(STANCE_ORDER.length - 1, Math.max(0, index + delta));
  return STANCE_ORDER[next] ?? stance;
}

/** Replays the learner's previous messages, so the server needs no stored session state. */
export function stanceFromHistory(
  history: readonly ConversationMessage[],
  isFlagged: (message: string) => boolean,
  start: CharacterState = INITIAL_STANCE,
): CharacterState {
  return history
    .filter((message) => message.role === 'learner')
    .reduce<CharacterState>(
      (stance, message) =>
        applyDelta(stance, stanceDelta(message.content, isFlagged(message.content))),
      start,
    );
}
