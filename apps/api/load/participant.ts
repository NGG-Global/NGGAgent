import { cookieHeader } from '../test/support/supabase';
import type { SimClock } from './clock';
import { seeded } from './clock';

/** What one virtual participant does, decided before the run from the scenario's seed. */
export interface ParticipantPlan {
  index: number;
  /** Simulated milliseconds after the start. */
  arriveAt: number;
  turns: number;
  /** Simulated typing and reading time before each message. */
  thinkMs: [number, number];
  /** Sends every message twice at once with the same request key (a double click). */
  duplicate: boolean;
  /** Loses the answer to one message and sends it again; also loses its session cookie once. */
  reconnect: boolean;
  /** Waits for everyone before asking for feedback (simultaneous completion). */
  barrier: boolean;
}

export interface ParticipantResult {
  index: number;
  outcome: 'completed' | 'turned_away' | 'gave_up_waiting' | 'gave_up_turns' | 'unfinished';
  admittedAfterMs: number | null;
  positions: number[];
  sessionId: string | null;
  /** Session ids seen for this participant (a reconnection must keep the same one). */
  sessionIds: Set<string>;
  turnsAttempted: number;
  turnsStored: number;
  /** Simulated milliseconds from first send to the stored reply, including waits. */
  turnLatencies: number[];
  waitNotices: number;
  errors: Record<string, number>;
  /** Replies that differed between duplicate submissions of the same message. */
  duplicateMismatches: number;
  replies: string[];
  feedback: 'ready' | 'deferred' | 'cancelled' | 'pending' | 'failed' | 'none';
  feedbackLatencyMs: number | null;
}

export interface ParticipantEnv {
  clock: SimClock;
  token: string;
  /** Requests go through the Worker app in process. */
  request: (path: string, init: RequestInit) => Response | Promise<Response>;
  /** The simulated time after which participants stop trying. */
  deadline: number;
  /** Resolves when every participant has finished talking (simultaneous completion). */
  barrier: Promise<void>;
  arrivedAtBarrier: (index: number) => void;
}

const ORIGIN = 'http://localhost';
/** About 140 characters with the marker, the length the capacity estimator assumes. */
const MESSAGE =
  'אני רוצה להבין מה קרה בשבועות האחרונים מבחינתך, מה הקשה עליך לעמוד בזמנים, ואיך אוכל לעזור כדי שנגיע יחד לפתרון שמתאים לצוות.';

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return ((await response.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
}

const errorCode = (body: Record<string, unknown>) =>
  String((body.error as { code?: string } | undefined)?.code ?? 'unknown');

/** Server retry hints are in simulated time (they come from the coordinator's clock). */
function retryAfterMs(response: Response, fallback: number): number {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : fallback;
}

export async function runParticipant(
  plan: ParticipantPlan,
  env: ParticipantEnv,
): Promise<ParticipantResult> {
  const { clock } = env;
  const random = seeded(plan.index * 7919 + 17);
  let cookies = '';
  const result: ParticipantResult = {
    index: plan.index,
    outcome: 'unfinished',
    admittedAfterMs: null,
    positions: [],
    sessionId: null,
    sessionIds: new Set(),
    turnsAttempted: 0,
    turnsStored: 0,
    turnLatencies: [],
    waitNotices: 0,
    errors: {},
    duplicateMismatches: 0,
    replies: [],
    feedback: 'none',
    feedbackLatencyMs: null,
  };
  const fail = (code: string) => {
    result.errors[code] = (result.errors[code] ?? 0) + 1;
  };
  const send = async (path: string, init: RequestInit = {}, keep = true) => {
    const response = await env.request(path, {
      ...init,
      headers: {
        Origin: ORIGIN,
        ...(cookies ? { Cookie: cookies } : {}),
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    if (keep) cookies = cookieHeader(response, cookies);
    return response;
  };
  const expired = () => clock.elapsed() > env.deadline;
  /**
   * Waits as a browser would: at most a minute at a time (a server hint can point to the next
   * day once a daily allowance is used up) and never past the participant's deadline.
   */
  const nap = (simMs: number) =>
    clock.sleep(Math.max(0, Math.min(simMs, 60_000, env.deadline - clock.elapsed() + 1000)));

  try {
    await clock.sleep(plan.arriveAt);
    const arrived = clock.elapsed();

    // ---- Waiting room --------------------------------------------------------------------
    const join = async (): Promise<boolean> => {
      for (;;) {
        if (expired()) {
          result.outcome = 'gave_up_waiting';
          return false;
        }
        const response = await send(`/api/links/${env.token}/sessions`, {
          method: 'POST',
          body: JSON.stringify({ alias: `משתתף ${plan.index}` }),
        });
        const body = await readJson(response);
        if (response.status === 201) {
          const id = /ngg_participant=([0-9a-f-]{36})\./.exec(cookies)?.[1] ?? null;
          if (id) {
            result.sessionId = id;
            result.sessionIds.add(id);
          }
          return true;
        }
        if (response.status === 202) {
          const status = String(body.status);
          if (typeof body.position === 'number') result.positions.push(body.position);
          if (status === 'closed' || status === 'full') {
            result.outcome = 'turned_away';
            return false;
          }
          await nap(Number(body.retryAfterMs ?? 5000));
          continue;
        }
        fail(`join_${errorCode(body)}`);
        await nap(retryAfterMs(response, 5000));
      }
    };
    if (!(await join())) return result;
    result.admittedAfterMs = clock.elapsed() - arrived;

    if (plan.reconnect) {
      // The browser loses its session cookie (another tab, cleared cookies): the waiting-room
      // ticket brings the same session back.
      cookies = cookies
        .split('; ')
        .filter((pair) => !pair.startsWith('ngg_participant='))
        .join('; ');
      if (!(await join())) return result;
    }

    // ---- Conversation ----------------------------------------------------------------------
    for (let turn = 1; turn <= plan.turns; turn += 1) {
      const [low, high] = plan.thinkMs;
      await clock.sleep(low + random() * (high - low));
      if (expired()) {
        result.outcome = 'gave_up_turns';
        break;
      }
      result.turnsAttempted += 1;
      const key = `load-p${plan.index}-t${turn}-${Math.floor(random() * 1e9).toString(36)}`;
      const message = `ref p${plan.index}t${turn} ${MESSAGE}`;
      const started = clock.elapsed();
      const turnRequest = (keep = true) =>
        send(
          '/api/session/turns',
          {
            method: 'POST',
            body: JSON.stringify({ message }),
            headers: { 'Idempotency-Key': key },
          },
          keep,
        );

      if (plan.reconnect && turn === 2) {
        // The first answer is lost (the connection dropped); the server finishes it anyway.
        void turnRequest(false).catch(() => undefined);
        await clock.sleep(1500);
      }

      type Stored = { reply?: { content?: string }; completion?: unknown };
      let stored = null as Stored | null;
      let ended = false;
      for (let attempt = 0; attempt < 40 && !expired(); attempt += 1) {
        const responses = plan.duplicate
          ? await Promise.all([turnRequest(), turnRequest(false)])
          : [await turnRequest()];
        const [first] = responses;
        if (!first) break;
        const body = await readJson(first);
        if (first.status === 200) {
          stored = body as Stored;
          if (plan.duplicate) {
            const second = responses[1];
            const other = second ? await readJson(second) : {};
            const a = (body.reply as { content?: string } | undefined)?.content;
            const b = (other.reply as { content?: string } | undefined)?.content;
            // The twin may still be waiting; when both answered they must agree.
            if (second?.status === 200 && a !== b) result.duplicateMismatches += 1;
          }
          break;
        }
        const code = errorCode(body);
        if (first.status === 409) {
          ended = true;
          break;
        }
        if (
          first.status === 503 &&
          ['capacity_exceeded', 'ai_unavailable', 'ai_paused'].includes(code)
        ) {
          // The participant sees a waiting notice; the same request key is sent again.
          result.waitNotices += 1;
          await nap(retryAfterMs(first, 10_000));
          continue;
        }
        fail(`turn_${code}`);
        await nap(retryAfterMs(first, 5000));
      }
      if (!stored) {
        if (!ended) result.outcome = 'gave_up_turns';
        break;
      }
      result.turnsStored += 1;
      result.turnLatencies.push(clock.elapsed() - started);
      if (stored.reply?.content) result.replies.push(stored.reply.content);
      if (stored.completion) break;
    }

    // ---- End and feedback ------------------------------------------------------------------
    const end = await send('/api/session/end', { method: 'POST' });
    if (end.status !== 200) fail(`end_${errorCode(await readJson(end))}`);
    if (result.outcome === 'unfinished') result.outcome = 'completed';
    env.arrivedAtBarrier(plan.index);
    if (plan.barrier) await env.barrier;
    if (result.turnsStored === 0) return result;

    const asked = clock.elapsed();
    let retried = false;
    result.feedback = 'pending';
    while (!expired()) {
      const response = await send(`/api/session/evaluation${retried ? '?retry=1' : ''}`, {
        method: 'POST',
      });
      const body = await readJson(response);
      if (response.status === 200) {
        result.feedback = 'ready';
        result.feedbackLatencyMs = clock.elapsed() - asked;
        break;
      }
      if (response.status === 202) {
        if (body.status === 'deferred') {
          result.feedback = body.reason === 'cancelled' ? 'cancelled' : 'deferred';
          if (body.reason === 'cancelled') break;
        }
        await nap(Math.max(2000, Number(body.retryAfterMs ?? 5000)));
        continue;
      }
      fail(`feedback_${errorCode(body)}`);
      if (retried) {
        result.feedback = 'failed';
        break;
      }
      // The participant presses "try again" after a minute.
      retried = true;
      await nap(60_000);
    }
    return result;
  } catch (error) {
    fail(`exception_${error instanceof Error ? error.name : 'unknown'}`);
    return result;
  } finally {
    env.arrivedAtBarrier(plan.index);
  }
}
