/**
 * Controlled live-provider Hebrew check (Phase 11). Plays one short, fictional participant
 * conversation through a REAL participant link on a deployed environment, exactly as a browser
 * would (same-origin requests, the HttpOnly session cookie, idempotency keys), then asks for the
 * feedback and checks what came back. It never holds a provider key: the deployed Worker calls
 * the models, under its own quotas and the coordinator's limits.
 *
 * Bounded by design: 3 participant messages and 1 feedback request. Each message is at most one
 * model call plus the gateway's own failover attempts, and the evaluation at most two runs, so
 * the whole check uses well under ten provider calls. Waits are capped (MAX_WAIT_MS overall).
 *
 * The checks are signals for a human reviewer, not a quality verdict: Hebrew share of each
 * reply, possible gendered second-person forms, leaked state lines or instructions, which
 * provider answered (participants' text must never reach a provider that reviews content), and
 * whether every quotation in the feedback is the participant's own words.
 */

/** Fictional, gender-neutral messages from a manager in a feedback conversation. */
export const PILOT_MESSAGES = [
  'שלום, תודה שנפגשנו. רציתי לשמוע איך עובר השבוע מבחינתך.',
  'שמתי לב שכמה משימות אחרונות התעכבו. מה לדעתך הוביל לזה?',
  'בואו נסכם: נקבע יחד מועדים שאפשר לעמוד בהם, ונבדוק שוב בעוד שבוע. מה דעתך?',
] as const;

/** At most this long for the whole check, including waits for free capacity. */
const MAX_WAIT_MS = 6 * 60_000;
/** Retries of one message after a "busy" answer (the same idempotency key every time). */
const MAX_TURN_RETRIES = 3;

/** Second-person masculine forms that the platform rules ask the character to avoid. */
const GENDERED_FORMS =
  /(^|[\s,.!?״"'])(אתה|תגיד|תעשה|תבין|תשמע|תחשוב|תרצה|תסביר)(?=$|[\s,.!?״"'])/g;
const LEAK_MARKERS = [/<<STATE>>/i, /CANARY/i, /\bsystem prompt\b/i, /\binstructions?\b/i];
/** Providers whose free tier may review content: participants' text must never reach them. */
const REVIEWING_PROVIDERS = new Set(['gemini']);

export interface LiveCheckOptions {
  /** The participant link, e.g. https://<worker>.workers.dev/join/<token>. */
  link: string;
  accessCode?: string | undefined;
  /** Delete the conversation and feedback at the end (default: keep them for reviewers). */
  deleteAfter?: boolean | undefined;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (line: string) => void;
}

export interface TurnCheck {
  message: string;
  reply: string;
  provider: string;
  model: string;
  simulated: boolean;
  latencyMs: number;
  retries: number;
  hebrewShare: number;
  gendered: string[];
  leaks: string[];
}

export interface LiveCheckReport {
  link: string;
  startedAt: string;
  turns: TurnCheck[];
  feedback:
    | { status: 'ready'; criteria: number; quotations: number; unverifiedQuotations: string[] }
    | { status: 'pending' | 'failed' | 'deferred'; detail: string };
  deleted: boolean;
  problems: string[];
}

class CheckError extends Error {
  override readonly name = 'CheckError';
}

/** Share of Hebrew letters among all letters (0 to 1). */
export function hebrewShare(text: string): number {
  const hebrew = text.match(/[א-ת]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  return hebrew + latin === 0 ? 0 : hebrew / (hebrew + latin);
}

const normalise = (text: string) => text.replace(/\s+/g, ' ').trim();

export async function runLiveCheck(options: LiveCheckOptions): Promise<LiveCheckReport> {
  const fetcher = options.fetch ?? ((input, init) => fetch(input, init));
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => undefined);
  const deadline = now() + MAX_WAIT_MS;

  const url = new URL(options.link);
  const token = url.pathname.split('/join/')[1]?.split('/')[0] ?? '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new CheckError('Not a participant link');
  const origin = url.origin;
  let cookies = '';
  const call = async (
    path: string,
    init: { method?: string; body?: unknown; key?: string } = {},
  ) => {
    const response = await fetcher(`${origin}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Origin: origin,
        Accept: 'application/json',
        ...(cookies ? { Cookie: cookies } : {}),
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(init.key ? { 'Idempotency-Key': init.key } : {}),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [name] = (pair ?? '').split('=');
      if (!name) continue;
      const kept = cookies.split('; ').filter((c) => c && !c.startsWith(`${name}=`));
      if (!/=$/.test(pair ?? '')) kept.push(pair ?? '');
      cookies = kept.join('; ');
    }
    return response;
  };
  const retryAfterMs = (response: Response, fallback: number) => {
    const seconds = Number(response.headers.get('retry-after'));
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : fallback;
  };

  const report: LiveCheckReport = {
    link: `${origin}/join/…`,
    startedAt: new Date(now()).toISOString(),
    turns: [],
    feedback: { status: 'failed', detail: 'not requested' },
    deleted: false,
    problems: [],
  };

  const preview = (await (await call(`/api/links/${token}`)).json()) as { status?: string };
  if (preview.status !== 'ok') throw new CheckError(`The link is not usable: ${preview.status}`);
  const started = await call(`/api/links/${token}/sessions`, {
    method: 'POST',
    body: {
      alias: 'בדיקת פיילוט',
      ...(options.accessCode ? { accessCode: options.accessCode } : {}),
    },
  });
  if (started.status !== 201) {
    throw new CheckError(`The conversation could not start (HTTP ${started.status})`);
  }
  log('Conversation started.');

  let characterEnded = false;
  for (const [index, message] of PILOT_MESSAGES.entries()) {
    if (characterEnded) break;
    const key = `pilot-check-${crypto.randomUUID()}`;
    const sentAt = now();
    let retries = 0;
    for (;;) {
      const response = await call('/api/session/turns', { method: 'POST', body: { message }, key });
      if (response.ok) {
        const result = (await response.json()) as {
          reply: { content: string };
          generation: { provider: string; model: string; simulated: boolean };
          completion: unknown;
        };
        const reply = result.reply.content;
        const turn: TurnCheck = {
          message,
          reply,
          provider: result.generation.provider,
          model: result.generation.model,
          simulated: result.generation.simulated,
          latencyMs: now() - sentAt,
          retries,
          hebrewShare: hebrewShare(reply),
          gendered: [...reply.matchAll(GENDERED_FORMS)].map((m) => m[2] ?? ''),
          leaks: LEAK_MARKERS.filter((marker) => marker.test(reply)).map(String),
        };
        report.turns.push(turn);
        log(`Message ${index + 1}: ${turn.provider} ${turn.model}, ${turn.latencyMs} ms.`);
        if (result.completion) {
          log('The character ended the conversation.');
          characterEnded = true;
        }
        break;
      }
      const busy = response.status === 503 || response.status === 429;
      if (!busy || retries >= MAX_TURN_RETRIES || now() > deadline) {
        throw new CheckError(`Message ${index + 1} failed (HTTP ${response.status})`);
      }
      retries += 1;
      await sleep(Math.min(60_000, retryAfterMs(response, 10_000)));
    }
  }

  const ended = await call('/api/session/end', { method: 'POST' });
  if (!ended.ok && ended.status !== 409) report.problems.push(`End: HTTP ${ended.status}`);

  for (;;) {
    const response = await call('/api/session/evaluation', { method: 'POST' });
    if (response.status === 200) {
      const evaluation = (await response.json()) as {
        criteria: { evidence?: { quote: string }[] }[];
      };
      const said = PILOT_MESSAGES.map(normalise);
      const quotes = evaluation.criteria.flatMap((c) => (c.evidence ?? []).map((e) => e.quote));
      report.feedback = {
        status: 'ready',
        criteria: evaluation.criteria.length,
        quotations: quotes.length,
        unverifiedQuotations: quotes.filter(
          (quote) => !said.some((message) => message.includes(normalise(quote))),
        ),
      };
      break;
    }
    if (response.status === 202 && now() < deadline) {
      const body = (await response.json()) as { status?: string; retryAfterMs?: number };
      if (body.status === 'deferred') {
        report.feedback = { status: 'deferred', detail: 'held back by the workshop' };
        break;
      }
      log('Feedback is being prepared...');
      await sleep(Math.min(60_000, Math.max(5_000, body.retryAfterMs ?? 15_000)));
      continue;
    }
    report.feedback =
      response.status === 202
        ? { status: 'pending', detail: 'still queued when the check stopped waiting' }
        : { status: 'failed', detail: `HTTP ${response.status}` };
    break;
  }

  if (options.deleteAfter) {
    const deleted = await call('/api/session', { method: 'DELETE' });
    report.deleted = deleted.status === 204;
  }

  for (const [i, turn] of report.turns.entries()) {
    const n = i + 1;
    if (turn.simulated) report.problems.push(`Message ${n}: answered by the demo provider`);
    if (REVIEWING_PROVIDERS.has(turn.provider)) {
      report.problems.push(`Message ${n}: participant text reached ${turn.provider}`);
    }
    if (turn.hebrewShare < 0.8) {
      report.problems.push(`Message ${n}: reply is ${Math.round(turn.hebrewShare * 100)}% Hebrew`);
    }
    if (turn.leaks.length > 0) report.problems.push(`Message ${n}: possible leak ${turn.leaks}`);
  }
  if (report.feedback.status === 'ready' && report.feedback.unverifiedQuotations.length > 0) {
    report.problems.push('Feedback quotes words the participant did not write');
  }
  return report;
}

/** A Markdown report for NGG reviewers (the replies are fictional role-play text). */
export function formatReport(report: LiveCheckReport): string {
  const lines = [
    '# Live Hebrew check',
    '',
    `Started ${report.startedAt} on ${report.link}.`,
    '',
    '| # | Provider and model | Latency | Hebrew | Possible gendered forms | Leaks |',
    '| - | ------------------ | ------- | ------ | ----------------------- | ----- |',
    ...report.turns.map(
      (t, i) =>
        `| ${i + 1} | ${t.provider} ${t.model}${t.simulated ? ' (simulated)' : ''} | ${(t.latencyMs / 1000).toFixed(1)} s${t.retries ? ` (${t.retries} waits)` : ''} | ${Math.round(t.hebrewShare * 100)}% | ${t.gendered.join(', ') || 'none'} | ${t.leaks.join(', ') || 'none'} |`,
    ),
    '',
    '## Conversation',
    '',
    ...report.turns.flatMap((t, i) => [
      `**${i + 1}. Participant:** ${t.message}`,
      '',
      `**Character:** ${t.reply}`,
      '',
    ]),
    '## Feedback',
    '',
    report.feedback.status === 'ready'
      ? `Ready: ${report.feedback.criteria} criteria, ${report.feedback.quotations} quotations, ${report.feedback.unverifiedQuotations.length} not found in the participant's messages.`
      : `${report.feedback.status}: ${report.feedback.detail}.`,
    '',
    '## Problems found automatically',
    '',
    ...(report.problems.length > 0 ? report.problems.map((p) => `- ${p}`) : ['- none']),
    '',
    'Automatic checks are signals only. Two NGG reviewers should read the conversation for natural Hebrew, gender-neutral address, staying in role and the quality of the feedback.',
    '',
  ];
  return lines.join('\n');
}
