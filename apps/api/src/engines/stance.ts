import type { CharacterState } from '@ngg/shared';

/**
 * The visible mood cue, from most guarded to most engaged. The engine derives it from the
 * character's state variables (`characterStateOf` in state.ts); the scripted demo lines are
 * grouped by it.
 */
export const STANCE_ORDER: readonly CharacterState[] = [
  'defensive',
  'guarded',
  'neutral',
  'open',
  'engaged',
];
