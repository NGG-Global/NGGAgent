import type { CharacterState, ConversationMessage } from '@ngg/shared';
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
 * Phase 1 heuristic stance tracker. Each learner message moves the character at most one
 * step: blame moves it down; acknowledgement or a genuine question moves it up.
 * Messages flagged as injection attempts never move the stance.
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
): CharacterState {
  return history
    .filter((message) => message.role === 'learner')
    .reduce<CharacterState>(
      (stance, message) =>
        applyDelta(stance, stanceDelta(message.content, isFlagged(message.content))),
      INITIAL_STANCE,
    );
}
