import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  AdmissionStatus,
  ConversationMessage,
  EvaluationResponse,
  LinkPreview,
  ParticipantSessionView,
  PublicSimulation,
} from '@ngg/shared';
import { ApiRequestError, newRequestKey, participantApi, toApiRequestError } from '../../lib/api';
import { ParticipantSessionContext } from './session-context';
import type { BeginOptions, ParticipantSession } from './session-context';

/** Automatic attempts while AI capacity is busy, before the participant is asked to retry. */
const MAX_WAITS = 6;
/** The longest pause between checks while the feedback is queued. */
const MAX_FEEDBACK_WAIT_MS = 60_000;
/**
 * Checks in the waiting room: never slower than this, so the participant keeps counting as
 * present (the server forgets a place that has not been asked about for 90 seconds).
 */
const MAX_ADMISSION_WAIT_MS = 30_000;
/** Connection failures tolerated in a row while waiting, before the participant is told. */
const MAX_ADMISSION_FAILURES = 5;
/**
 * The longest pause before a message is sent again while capacity is busy. The server may
 * suggest much longer (a used-up daily allowance resets at midnight); the participant should
 * still see progress and be able to try again.
 */
const MAX_TURN_WAIT_MS = 60_000;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });

/**
 * A live session from a participant link. The transcript and state live on the server; this
 * provider only holds what is on screen. A message keeps its request key until it is answered,
 * so a retry after an interruption never produces a second reply. While no AI capacity is free
 * the participant sees a waiting notice, never invented character text.
 */
export function LiveSessionProvider({
  token,
  simulation,
  initial,
  preview,
  children,
}: {
  token: string;
  simulation: PublicSimulation;
  initial: ParticipantSessionView | null;
  /** The link as it was opened: workshop state, access requirements, branding and privacy. */
  preview: Pick<LinkPreview, 'workshop' | 'access' | 'branding' | 'privacy'>;
  children: ReactNode;
}) {
  const [view, setView] = useState<ParticipantSessionView | null>(initial);
  /** What the participant entered with; the waiting room asks again with the same details. */
  const entry = useRef<BeginOptions>({});
  const [evaluation, setEvaluation] = useState<EvaluationResponse | null>(
    initial?.evaluation.report ?? null,
  );
  const [busy, setBusy] = useState<ParticipantSession['busy']>('idle');
  const [error, setError] = useState<ApiRequestError | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [waitingUntil, setWaitingUntil] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<ParticipantSession['feedback']>({
    status: initial?.evaluation.report ? 'ready' : 'none',
    nextCheckAt: null,
  });
  const [admission, setAdmission] = useState<AdmissionStatus | null>(null);
  const pendingKey = useRef<{ text: string; key: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const feedbackController = useRef<AbortController | null>(null);
  const admissionController = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      controller.current?.abort();
      feedbackController.current?.abort();
      admissionController.current?.abort();
    },
    [],
  );

  /**
   * Drives the feedback job: asks the API, and while the job is queued (no free capacity, a
   * used-up free quota, a paused service) checks again after the time the API suggests. Only
   * one loop runs at a time; it stops when the page closes. A failure is shown as such.
   */
  const requestFeedback = useCallback((retry = false) => {
    if (feedbackController.current) return;
    const own = new AbortController();
    feedbackController.current = own;
    setFeedback({ status: 'pending', nextCheckAt: null });
    void (async () => {
      let again = retry;
      try {
        for (;;) {
          const result = await participantApi.evaluation({ retry: again, signal: own.signal });
          again = false;
          if (!('status' in result)) {
            setEvaluation(result);
            setFeedback({ status: 'ready', nextCheckAt: null });
            return;
          }
          if (result.status === 'deferred') {
            const reason = result.reason ?? 'facilitator';
            // Cancelled feedback will not come: stop asking.
            if (reason === 'cancelled' || result.retryAfterMs === 0) {
              setFeedback({ status: 'deferred', reason, nextCheckAt: null });
              return;
            }
            const wait = Math.min(MAX_FEEDBACK_WAIT_MS, Math.max(5000, result.retryAfterMs));
            setFeedback({ status: 'deferred', reason, nextCheckAt: Date.now() + wait });
            await sleep(wait, own.signal);
            continue;
          }
          const pause = Math.min(MAX_FEEDBACK_WAIT_MS, Math.max(2000, result.retryAfterMs));
          setFeedback({ status: 'pending', nextCheckAt: Date.now() + pause });
          await sleep(pause, own.signal);
        }
      } catch {
        if (!own.signal.aborted) setFeedback({ status: 'failed', nextCheckAt: null });
      } finally {
        if (feedbackController.current === own) feedbackController.current = null;
      }
    })();
  }, []);

  const adopt = useCallback((next: ParticipantSessionView) => {
    setView(next);
    if (next.evaluation.report) setEvaluation(next.evaluation.report);
  }, []);

  /**
   * Waits in a workshop's waiting room: asks again after the time the server suggests (fair,
   * first come first served on the server) until the participant is admitted, the workshop
   * closes, or the page closes. Only one loop runs at a time.
   */
  const waitForAdmission = useCallback(
    (first: AdmissionStatus) => {
      if (admissionController.current || first.retryAfterMs === 0) return;
      const own = new AbortController();
      admissionController.current = own;
      void (async () => {
        let status = first;
        let failures = 0;
        try {
          while (status.retryAfterMs > 0) {
            await sleep(Math.min(MAX_ADMISSION_WAIT_MS, status.retryAfterMs), own.signal);
            let result: Awaited<ReturnType<typeof participantApi.start>>;
            try {
              result = await participantApi.start(token, entry.current);
              failures = 0;
              setError(null);
            } catch (caught) {
              const failure = toApiRequestError(caught);
              failures += 1;
              // Too many requests: keep the place and ask again after the usual pause.
              const transient = failure.code === 'network_error' || failure.code === 'rate_limited';
              if (!transient || failures >= MAX_ADMISSION_FAILURES) {
                setError(failure);
                setAdmission(null);
                return;
              }
              continue;
            }
            if ('transcript' in result) {
              setAdmission(null);
              adopt(result);
              return;
            }
            status = result;
            setAdmission(result);
          }
        } catch {
          // Aborted: the page closed or the participant left the queue.
        } finally {
          if (admissionController.current === own) admissionController.current = null;
        }
      })();
    },
    [adopt, token],
  );

  const begin = useCallback(
    async (options: BeginOptions = {}) => {
      if (view) return true;
      if (admissionController.current) return false;
      setError(null);
      entry.current = options;
      try {
        const result = await participantApi.start(token, options);
        if ('transcript' in result) {
          setAdmission(null);
          adopt(result);
          return true;
        }
        setAdmission(result);
        waitForAdmission(result);
        return false;
      } catch (caught) {
        setError(toApiRequestError(caught));
        return false;
      }
    },
    [adopt, token, view, waitForAdmission],
  );

  const leaveQueue = useCallback(async () => {
    admissionController.current?.abort();
    admissionController.current = null;
    setAdmission(null);
    await participantApi.leaveQueue(token).catch(() => undefined);
  }, [token]);

  const send = useCallback(
    async (message: string) => {
      if (!view) return false;
      const abort = new AbortController();
      controller.current = abort;
      const key = pendingKey.current?.text === message ? pendingKey.current.key : newRequestKey();
      pendingKey.current = { text: message, key };
      setBusy('sending');
      setError(null);
      setPending(message);
      setStreaming(null);
      try {
        for (let attempt = 0; ; attempt += 1) {
          const outcome = await participantApi.turn(
            message,
            key,
            {
              onDelta: (text) => setStreaming((current) => (current ?? '') + text),
              onReset: () => setStreaming(null),
            },
            abort.signal,
          );
          if (outcome.kind === 'done') {
            const { result } = outcome;
            setView((current) =>
              current
                ? {
                    ...current,
                    transcript: [...current.transcript, result.learner, result.reply],
                    learnerTurns: result.learnerTurns,
                    characterState: result.characterState,
                    completion: result.completion,
                    status: result.completion ? 'ended' : current.status,
                  }
                : current,
            );
            pendingKey.current = null;
            return true;
          }
          if (attempt >= MAX_WAITS) throw new ApiRequestError('capacity_exceeded', 503, 'Busy');
          setStreaming(null);
          const wait = Math.min(MAX_TURN_WAIT_MS, outcome.retryAfterMs);
          setWaitingUntil(Date.now() + wait);
          await sleep(wait, abort.signal);
          setWaitingUntil(null);
        }
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === 'AbortError') return false;
        const failure = toApiRequestError(caught);
        // After an interruption the server may have stored the exchange: reload and check.
        if (failure.code === 'network_error') {
          try {
            const fresh = await participantApi.session();
            const last = fresh.transcript.at(-2);
            if (fresh.learnerTurns > (view.learnerTurns ?? 0) && last?.content === message.trim()) {
              adopt(fresh);
              pendingKey.current = null;
              return true;
            }
          } catch {
            // Still offline: report the original failure.
          }
        }
        if (failure.code === 'conflict') {
          // The conversation ended on the server (time limit or completion): show it.
          await participantApi
            .session()
            .then(adopt)
            .catch(() => undefined);
        }
        setError(failure);
        return false;
      } finally {
        setPending(null);
        setStreaming(null);
        setWaitingUntil(null);
        setBusy('idle');
      }
    },
    [adopt, view],
  );

  const end = useCallback(async () => {
    if (!view) return false;
    setBusy('evaluating');
    setError(null);
    try {
      if (view.status === 'active') adopt(await participantApi.end());
      // The report page shows the feedback as it becomes ready (or that it is pending).
      if (!evaluation) requestFeedback();
      return true;
    } catch (caught) {
      setError(toApiRequestError(caught));
      return false;
    } finally {
      setBusy('idle');
    }
  }, [adopt, view, evaluation, requestFeedback]);

  const restart = useCallback(async () => {
    setError(null);
    try {
      const next = await participantApi.restart();
      feedbackController.current?.abort();
      feedbackController.current = null;
      setEvaluation(null);
      setFeedback({ status: 'none', nextCheckAt: null });
      adopt(next);
      return true;
    } catch (caught) {
      setError(toApiRequestError(caught));
      return false;
    }
  }, [adopt]);

  /** Deletes the conversation and feedback on the server; the page then shows that it is gone. */
  const deleteSession = useCallback(async () => {
    setError(null);
    try {
      controller.current?.abort();
      feedbackController.current?.abort();
      feedbackController.current = null;
      await participantApi.deleteSession();
      setEvaluation(null);
      setFeedback({ status: 'none', nextCheckAt: null });
      setView((current) =>
        current
          ? {
              ...current,
              status: 'ended',
              transcript: [],
              learnerTurns: 0,
              canRestart: false,
              removed: true,
              evaluation: { ...current.evaluation, report: null },
            }
          : current,
      );
      return true;
    } catch (caught) {
      setError(toApiRequestError(caught));
      return false;
    }
  }, []);

  const transcript = useMemo<ConversationMessage[]>(() => {
    const stored: ConversationMessage[] = view
      ? view.transcript.map((m) => ({ role: m.role, content: m.content }))
      : [{ role: 'character', content: simulation.character.openingLine }];
    if (pending !== null) stored.push({ role: 'learner', content: pending });
    if (pending !== null && streaming) stored.push({ role: 'character', content: streaming });
    return stored;
  }, [view, pending, streaming, simulation.character.openingLine]);

  const learnerTurns = view?.learnerTurns ?? 0;
  const maxTurns = view?.maxTurns ?? simulation.maxTurns;
  const value: ParticipantSession = {
    simulation: view?.simulation ?? simulation,
    transcript,
    learnerTurns,
    turnsRemaining: Math.max(0, maxTurns - learnerTurns),
    started: view !== null,
    ready: view !== null,
    evaluation,
    feedback: evaluation ? { status: 'ready', nextCheckAt: null } : feedback,
    busy,
    error,
    simulated: view?.simulated ?? false,
    streaming,
    waitingUntil,
    completion: view?.completion ?? null,
    endsAt: view && view.timeLimitMinutes !== null ? view.endsAt : null,
    canRestart: view?.canRestart ?? false,
    admission,
    workshop: preview.workshop ?? null,
    branding: view?.branding ?? preview.branding,
    access: preview.access,
    privacy: preview.privacy,
    removed: view?.removed ?? false,
    deleteSession: view ? deleteSession : null,
    begin,
    leaveQueue,
    send,
    end,
    requestFeedback,
    restart,
  };

  return <ParticipantSessionContext value={value}>{children}</ParticipantSessionContext>;
}
