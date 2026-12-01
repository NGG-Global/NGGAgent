import { createContext, useContext } from 'react';
import type {
  AdmissionStatus,
  ConversationMessage,
  EvaluationResponse,
  LinkPreview,
  ParticipantBranding,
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
   * next check is at `nextCheckAt`), held back by the workshop (`deferred`, with the reason),
   * or could not be prepared. Never an invented report.
   */
  feedback: {
    status: 'none' | 'pending' | 'deferred' | 'failed' | 'ready';
    nextCheckAt: number | null;
    reason?: FeedbackDeferral;
  };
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
  /**
   * A workshop's waiting room, while the participant waits to be admitted (null otherwise).
   * The provider asks again on its own; the conversation opens once a place is free.
   */
  admission: AdmissionStatus | null;
  /** The workshop's admission state when the link was opened (null outside a workshop). */
  workshop: { state: 'not_started' | 'open' | 'paused' | 'closed' } | null;
  /** The organisation's identity, or NGG's (all null). */
  branding: ParticipantBranding;
  /** What the link asks for before entering (null: nothing, as in the demo). */
  access: LinkPreview['access'];
  /** Who sees the conversation and how long it is kept (null: the demo, kept in this browser). */
  privacy: LinkPreview['privacy'];
  /** The participant deleted the conversation and feedback. */
  removed: boolean;
  /**
   * Prepares the attempt (a live session is created on the server). False on failure or while
   * the participant waits in a workshop's waiting room (see `admission`).
   */
  begin: (options?: BeginOptions) => Promise<boolean>;
  /**
   * Deletes the conversation and feedback (live sessions). Null where there is nothing on a
   * server to delete.
   */
  deleteSession: (() => Promise<boolean>) | null;
  /** Leaves a workshop's waiting room. */
  leaveQueue: () => Promise<void>;
  send: (message: string) => Promise<boolean>;
  /** Ends the conversation if needed and starts preparing the feedback report. */
  end: () => Promise<boolean>;
  /** Asks for the feedback (again after a failure, when `retry` is set). */
  requestFeedback: (retry?: boolean) => void;
  restart: () => Promise<boolean>;
}

/** What the participant gives when entering: an optional nickname and the link's access code. */
export interface BeginOptions {
  alias?: string;
  accessCode?: string;
}

/** Why a workshop holds feedback back. */
export type FeedbackDeferral = 'after_dialogue' | 'facilitator' | 'paused' | 'cancelled';

export const ParticipantSessionContext = createContext<ParticipantSession | null>(null);

export function useParticipantSession(): ParticipantSession {
  const value = useContext(ParticipantSessionContext);
  if (!value) throw new Error('useParticipantSession must be used inside the participant layout');
  return value;
}
