import { createContext, useContext } from 'react';
import type {
  ConversationMessage,
  EvaluationResponse,
  PublicSimulation,
  SessionCompletion,
} from '@ngg/shared';
import type { ApiRequestError } from '../../lib/api';

/**
 * One participant attempt, as the screens see it. Two providers implement it: the scripted
 * demo (transcript in this browser) and live sessions from a participant link (transcript on
 * the server, resumable). Screens never see state variables or hidden configuration.
 */
export interface ParticipantSession {
  simulation: PublicSimulation;
  /** Full numbered transcript, starting with the character's opening line (utterance 1). */
  transcript: ConversationMessage[];
  learnerTurns: number;
  turnsRemaining: number;
  started: boolean;
  /** The conversation can be shown (a live session needs its server session first). */
  ready: boolean;
  evaluation: EvaluationResponse | null;
  /**
   * The feedback while it is not ready: being prepared (queued until AI capacity is free; the
   * next check is at `nextCheckAt`), or could not be prepared. Never an invented report.
   */
  feedback: { status: 'none' | 'pending' | 'failed' | 'ready'; nextCheckAt: number | null };
  busy: 'idle' | 'sending' | 'evaluating';
  error: ApiRequestError | null;
  /** Output from the deterministic demo provider, labelled as such. */
  simulated: boolean;
  /** The reply as it is being written (live sessions), or null. */
  streaming: string | null;
  /** While no AI capacity is free: when the next attempt is made (epoch ms). */
  waitingUntil: number | null;
  /** Set once the conversation has ended, and why. */
  completion: SessionCompletion | null;
  /** When the conversation ends automatically (time limit), if it has one. */
  endsAt: string | null;
  canRestart: boolean;
  /** Prepares the attempt (a live session is created on the server); false on failure. */
  begin: () => Promise<boolean>;
  send: (message: string) => Promise<boolean>;
  /** Ends the conversation if needed and starts preparing the feedback report. */
  end: () => Promise<boolean>;
  /** Asks for the feedback (again after a failure, when `retry` is set). */
  requestFeedback: (retry?: boolean) => void;
  restart: () => Promise<boolean>;
}

export const ParticipantSessionContext = createContext<ParticipantSession | null>(null);

export function useParticipantSession(): ParticipantSession {
  const value = useContext(ParticipantSessionContext);
  if (!value) throw new Error('useParticipantSession must be used inside the participant layout');
  return value;
}
