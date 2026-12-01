import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { ConversationMessageSchema, DEFAULT_BRANDING, EvaluationResponseSchema } from '@ngg/shared';
import type { ConversationMessage, EvaluationResponse, PublicSimulation } from '@ngg/shared';
import { api, toApiRequestError } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { readStorage, removeStorage, writeStorage } from '../../lib/storage';
import { ParticipantSessionContext } from './session-context';
import type { ParticipantSession } from './session-context';

const StoredSessionSchema = z.object({
  exchanges: z.array(ConversationMessageSchema),
  evaluation: EvaluationResponseSchema.nullable(),
});

// v2: feedback reports in the Phase 8 format. Earlier stored attempts are not read.
const storageKey = (id: string) => `ngg.participant.v2.${id}`;

/** Holds one participant attempt. Kept in sessionStorage so a refresh does not lose the conversation. */
export function ParticipantSessionProvider({
  simulation,
  children,
}: {
  simulation: PublicSimulation;
  children: ReactNode;
}) {
  const [state, setState] = useState(() => {
    const stored = readStorage('session', storageKey(simulation.id), (value) => {
      const parsed = StoredSessionSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    });
    return { exchanges: stored?.exchanges ?? [], evaluation: stored?.evaluation ?? null };
  });
  const [busy, setBusy] = useState<ParticipantSession['busy']>('idle');
  const [error, setError] = useState<ApiRequestError | null>(null);
  const [feedbackFailed, setFeedbackFailed] = useState(false);
  /** The learner's message, shown immediately while the reply is prepared. */
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    if (state.exchanges.length === 0 && !state.evaluation)
      removeStorage('session', storageKey(simulation.id));
    else writeStorage('session', storageKey(simulation.id), state);
  }, [state, simulation.id]);

  const history = useMemo<ConversationMessage[]>(
    () => [{ role: 'character', content: simulation.character.openingLine }, ...state.exchanges],
    [simulation.character.openingLine, state.exchanges],
  );
  const transcript = useMemo<ConversationMessage[]>(
    () => (pending === null ? history : [...history, { role: 'learner', content: pending }]),
    [history, pending],
  );
  const learnerTurns = state.exchanges.filter((message) => message.role === 'learner').length;

  const send = useCallback(
    async (message: string) => {
      setBusy('sending');
      setError(null);
      setPending(message);
      try {
        const turn = await api.sendDemoTurn(simulation.id, { history, message });
        setState((current) => ({
          ...current,
          exchanges: [
            ...current.exchanges,
            { role: 'learner', content: message },
            { role: 'character', content: turn.reply },
          ],
        }));
        return true;
      } catch (caught) {
        setError(toApiRequestError(caught));
        return false;
      } finally {
        setPending(null);
        setBusy('idle');
      }
    },
    [simulation.id, history],
  );

  const end = useCallback(async () => {
    setBusy('evaluating');
    setError(null);
    setFeedbackFailed(false);
    try {
      const evaluation: EvaluationResponse = await api.evaluateDemo(simulation.id, {
        transcript: history,
      });
      setState((current) => ({ ...current, evaluation }));
      return true;
    } catch (caught) {
      setError(toApiRequestError(caught));
      setFeedbackFailed(true);
      return false;
    } finally {
      setBusy('idle');
    }
  }, [simulation.id, history]);
  const requestFeedback = useCallback(() => void end(), [end]);

  const restart = useCallback(() => {
    setState({ exchanges: [], evaluation: null });
    setError(null);
    return Promise.resolve(true);
  }, []);
  const begin = useCallback(() => Promise.resolve(true), []);

  const value: ParticipantSession = {
    simulation,
    transcript,
    learnerTurns,
    turnsRemaining: Math.max(0, simulation.maxTurns - learnerTurns),
    started: state.exchanges.length > 0,
    ready: true,
    evaluation: state.evaluation,
    feedback: {
      status: state.evaluation
        ? 'ready'
        : busy === 'evaluating'
          ? 'pending'
          : feedbackFailed
            ? 'failed'
            : 'none',
      nextCheckAt: null,
    },
    busy,
    error,
    simulated: true,
    streaming: null,
    waitingUntil: null,
    completion: null,
    endsAt: null,
    canRestart: true,
    admission: null,
    workshop: null,
    branding: DEFAULT_BRANDING,
    access: null,
    privacy: null,
    removed: false,
    deleteSession: null,
    begin,
    leaveQueue: async () => undefined,
    send,
    end,
    requestFeedback,
    restart,
  };

  return <ParticipantSessionContext value={value}>{children}</ParticipantSessionContext>;
}
