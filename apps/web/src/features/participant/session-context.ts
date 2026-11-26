import { createContext, useContext } from 'react';
import type { ConversationMessage, EvaluationResponse, PublicSimulation } from '@ngg/shared';
import type { ApiRequestError } from '../../lib/api';

export interface ParticipantSession {
  simulation: PublicSimulation;
  /** Full numbered transcript, starting with the character's opening line (utterance 1). */
  transcript: ConversationMessage[];
  learnerTurns: number;
  turnsRemaining: number;
  started: boolean;
  evaluation: EvaluationResponse | null;
  busy: 'idle' | 'sending' | 'evaluating';
  error: ApiRequestError | null;
  send: (message: string) => Promise<boolean>;
  end: () => Promise<boolean>;
  restart: () => void;
}

export const ParticipantSessionContext = createContext<ParticipantSession | null>(null);

export function useParticipantSession(): ParticipantSession {
  const value = useContext(ParticipantSessionContext);
  if (!value) throw new Error('useParticipantSession must be used inside the participant layout');
  return value;
}
