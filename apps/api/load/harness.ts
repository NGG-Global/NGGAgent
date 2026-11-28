import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CoordinatorClient } from '../src/ai/gateway';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import { TEMPLATES } from '../src/templates';
import { FakeSupabaseAuth, SUPABASE_URL } from '../test/support/supabase';
import { createMember, createOrg, openProject } from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';
import { SimClock, percentile, seeded } from './clock';
import { runParticipant } from './participant';
import type { ParticipantPlan, ParticipantResult } from './participant';
import { SimulatedProviders } from './providers';
import type { ProviderBehaviour, ProviderName } from './providers';
import { serializedConnector } from './serialized-connector';
import type { DatabaseStats } from './serialized-connector';

export interface Scenario {
  id: string;
  title: string;
  participants: number;
  /** The workshop's simultaneous limit. */
  simultaneous: number;
  arrival: { kind: 'together' } | { kind: 'spread'; overMinutes: number };
  turns: number;
  evaluationTiming: 'immediate' | 'after_dialogue' | 'manual';
  /** Everyone asks for feedback at the same moment. */
  evaluationBarrier?: boolean;
  providers: Partial<Record<ProviderName, ProviderBehaviour>>;
  /** Replaces NGG's configured model ceilings (AI_MODELS limits) by model key. */
  modelLimits?: Record<string, Record<string, number>>;
  /** The database's concurrent-session limit per organisation (default: the shipped 8). */
  databaseConcurrentPerOrg?: number;
  /** A fixed delay per database statement, in real milliseconds (network round trip). */
  queryDelayMs?: number;
  /** Shares of participants who double-submit or lose a response and reconnect. */
  duplicateShare?: number;
  reconnectShare?: number;
  /** Facilitator processing of feedback after the conversations (manual timing). */
  facilitatorProcessing?: boolean;
  requestBudget?: number;
  /** Simulated minutes after which participants stop trying. */
  deadlineMinutes: number;
  seed: number;
}

export interface Invariant {
  name: string;
  ok: boolean;
  detail: string;
}

export interface ScenarioReport {
  id: string;
  title: string;
  speed: number;
  realSeconds: number;
  simulatedMinutes: number;
  participants: number;
  simultaneous: number;
  outcomes: Record<ParticipantResult['outcome'], number>;
  admitted: number;
  admissionWait: { p50Minutes: number | null; p95Minutes: number | null; maxPosition: number };
  turns: { attempted: number; stored: number; successRate: number };
  turnLatency: { p50Seconds: number | null; p95Seconds: number | null };
  waitNotices: { total: number; participants: number };
  feedback: Record<ParticipantResult['feedback'], number>;
  feedbackLatency: { p50Minutes: number | null; p95Minutes: number | null };
  completionRate: number;
  providers: Record<string, Record<string, number>>;
  coordinator: { maxQueue: number; maxInFlight: number; workshopRequests: number | null };
  peaks: { active: number; waiting: number };
  /** Worker requests made by participants and the facilitator's dashboard, per participant. */
  apiRequests: { total: number; perParticipant: number };
  database: {
    transactions: number;
    queries: number;
    waitP50Ms: number | null;
    waitP95Ms: number | null;
    holdP95Ms: number | null;
  };
  errors: Record<string, number>;
  invariants: Invariant[];
}

const ORIGIN = 'http://localhost';
const TEMPLATE = TEMPLATES[0];
if (!TEMPLATE) throw new Error('no template');

/** The deployed preview's model list and ceilings (apps/api/wrangler.jsonc, 2026-11-27). */
function deployedModels(overrides: Record<string, Record<string, number>> = {}) {
  const models = [
    {
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      label: 'GPT-OSS 120B (Groq)',
      purposes: ['roleplay'],
      hebrew: 'adequate',
      tier: 'standard',
      contextTokens: 131072,
      maxOutputTokens: 1024,
      json: true,
      reasoning: 'low',
      limits: { rpm: 20, rpd: 700, tpm: 5500, tpd: 140000, concurrency: 4 },
    },
    {
      provider: 'groq',
      model: 'openai/gpt-oss-20b',
      label: 'GPT-OSS 20B (Groq)',
      purposes: ['evaluation'],
      hebrew: 'adequate',
      tier: 'standard',
      contextTokens: 131072,
      maxOutputTokens: 1400,
      json: true,
      reasoning: 'low',
      limits: { rpm: 20, rpd: 700, tpm: 5500, tpd: 140000, concurrency: 4 },
    },
    {
      provider: 'workers-ai',
      model: '@cf/google/gemma-4-26b-a4b-it',
      label: 'Gemma 4 26B (Workers AI)',
      purposes: ['roleplay'],
      hebrew: 'adequate',
      tier: 'standard',
      contextTokens: 256000,
      maxOutputTokens: 600,
      json: false,
      reasoning: 'off',
      limits: { rpm: 60, rpd: 300, concurrency: 6 },
    },
    {
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash-Lite',
      purposes: ['roleplay'],
      hebrew: 'adequate',
      tier: 'standard',
      contextTokens: 1048576,
      maxOutputTokens: 1024,
      json: true,
      reasoning: 'low',
      reasoningTokens: 1024,
      limits: { rpm: 7, rpd: 250, tpm: 125000, concurrency: 3 },
    },
  ];
  return models.map((m) => {
    const key = `${m.provider}:${m.model}`;
    return overrides[key] ? { ...m, limits: { ...m.limits, ...overrides[key] } } : m;
  });
}

let auth: FakeSupabaseAuth | null = null;

/** Wraps the coordinator so its waits and job leases follow the simulated clock correctly. */
function acceleratedCoordinator(core: CoordinatorCore, clock: SimClock): CoordinatorClient {
  return {
    reserve: (input) => core.reserve({ ...input, waitMs: clock.toReal(input.waitMs) }),
    commit: (input) => core.commit(input),
    status: () => core.status(),
    setKillSwitch: (enabled) => core.setKillSwitch(enabled),
    resetCooldowns: (...args: Parameters<CoordinatorCore['resetCooldowns']>) =>
      core.resetCooldowns(...args),
    jobSubmit: (...args: Parameters<CoordinatorCore['jobSubmit']>) => core.jobSubmit(...args),
    jobGet: (...args: Parameters<CoordinatorCore['jobGet']>) => core.jobGet(...args),
    // A lease is wall time: simulated provider calls are short, database work is not scaled.
    jobClaim: (id, leaseMs) => core.jobClaim(id, leaseMs * clock.speed),
    jobRelease: (...args: Parameters<CoordinatorCore['jobRelease']>) => core.jobRelease(...args),
    jobRetry: (...args: Parameters<CoordinatorCore['jobRetry']>) => core.jobRetry(...args),
    jobFinish: (...args: Parameters<CoordinatorCore['jobFinish']>) => core.jobFinish(...args),
  };
}

export async function runScenario(scenario: Scenario, speed: number): Promise<ScenarioReport> {
  const realStart = Date.now();
  if (!auth) {
    auth = new FakeSupabaseAuth();
    await auth.init();
  }
  const fakeAuth = auth;
  const clock = new SimClock(speed);
  const db: TestDatabase = await openProject();
  try {
    return await run(scenario, clock, db, fakeAuth, realStart);
  } finally {
    await db.close();
  }
}

async function run(
  scenario: Scenario,
  clock: SimClock,
  db: TestDatabase,
  fakeAuth: FakeSupabaseAuth,
  realStart: number,
): Promise<ScenarioReport> {
  const org = await createOrg(db, `load-${scenario.id}`);
  const creator = await createMember(db, org, 'creator');
  // Per-minute database limits run on the database's real clock: scale them by the time
  // factor so they behave as they would in simulated time.
  const concurrent = scenario.databaseConcurrentPerOrg ?? 8;
  await db.query(
    `update ngg_simulation.app_limits
        set max_concurrent_sessions = greatest($1, 8), max_concurrent_sessions_per_org = $1,
            max_sessions_per_org_per_day = 1000,
            link_redemptions_per_minute = link_redemptions_per_minute * $2,
            requests_per_minute_per_session = requests_per_minute_per_session * $2,
            requests_per_minute_per_user = requests_per_minute_per_user * $2`,
    [concurrent, clock.speed],
  );

  const env: Bindings = {
    APP_ENV: 'development',
    APP_MODE: 'live',
    AUTH_MODE: 'supabase',
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    NGG_DATABASE_URL: 'postgres://configured-in-tests',
    AUTH_COOKIE_SECURE: 'false',
    AI_PROVIDER_ORDER: 'groq,workers-ai,gemini',
    GROQ_API_KEY: 'load-test-placeholder',
    GEMINI_API_KEY: 'load-test-placeholder',
    AI_MODELS: JSON.stringify(deployedModels(scenario.modelLimits)),
    AI_PROVIDER_LIMITS: JSON.stringify({ 'workers-ai': { rpm: 120, rpd: 300 } }),
    AI_GLOBAL_CONCURRENCY: '12',
    AI_DAILY_REQUEST_LIMIT: '1500',
    AI_STUDIO_DAILY_LIMIT: '300',
    AI_WORKSHOP_DAILY_LIMIT: '800',
  };
  const providers = new SimulatedProviders(clock, scenario.providers);
  (env as Record<string, unknown>).AI = providers.binding;
  const settings = parseAiSettings(env as Record<string, unknown>);
  const core = new CoordinatorCore(
    coordinatorConfig(settings),
    new MemoryCoordinatorStorage(),
    clock.now,
  );
  const stats: DatabaseStats = { transactions: 0, queries: 0, waits: [], holds: [] };
  const app = createApp({
    ...createDefaultDependencies(),
    fetch: fakeAuth.fetch,
    aiFetch: providers.fetch,
    aiCoordinator: acceleratedCoordinator(core, clock),
    connectDatabase: () => serializedConnector(db, stats, scenario.queryDelayMs ?? 0),
  });
  let apiRequests = 0;
  const request = (path: string, init: RequestInit) => {
    apiRequests += 1;
    return app.request(path, init, env);
  };
  const asCreator = async (path: string, method = 'GET', body?: unknown) => {
    const response = await request(path, {
      method,
      headers: {
        Origin: ORIGIN,
        Cookie: `ngg_access=${await fakeAuth.accessToken(creator)}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok)
      throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(json)}`);
    return json ?? {};
  };

  // ---- Workshop setup (as the facilitator would) ----------------------------------------
  const created = (await asCreator('/api/studio/simulations', 'POST', {
    organizationId: org,
    source: { kind: 'template', templateId: TEMPLATE?.id },
  })) as { simulation: { id: string; revision: number } };
  const published = (await asCreator(
    `/api/studio/simulations/${created.simulation.id}/publish`,
    'POST',
    { revision: created.simulation.revision },
  )) as { versions: { id: string }[] };
  const versionId = published.versions[0]?.id ?? '';
  const budget =
    scenario.requestBudget ??
    Math.min(100_000, Math.ceil(scenario.participants * (scenario.turns * 1.15 + 1.3) * 1.5) + 20);
  const workshop = (await asCreator('/api/studio/workshops', 'POST', {
    organizationId: org,
    config: {
      name: `עומס ${scenario.id}`,
      versionId,
      expectedParticipants: scenario.participants,
      maxSimultaneous: scenario.simultaneous,
      expectedDurationMinutes: 15,
      maxTurns: scenario.turns,
      admissionPolicy: 'open',
      admissionRatePerMinute: 5,
      evaluationTiming: scenario.evaluationTiming,
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 6 * 3_600_000).toISOString(),
      requestBudget: budget,
    },
  })) as { id: string };
  await asCreator(`/api/studio/workshops/${workshop.id}/controls`, 'POST', { action: 'open' });
  const link = (await asCreator(`/api/studio/workshops/${workshop.id}/link`, 'POST', {})) as {
    url: string;
  };
  const token = link.url.split('/join/')[1] ?? '';

  // ---- Participants -----------------------------------------------------------------------
  const random = seeded(scenario.seed);
  const plans: ParticipantPlan[] = Array.from({ length: scenario.participants }, (_, index) => ({
    index,
    arriveAt:
      scenario.arrival.kind === 'together'
        ? random() * 20_000
        : (index / scenario.participants) * scenario.arrival.overMinutes * 60_000 +
          random() * 20_000,
    turns: scenario.turns,
    thinkMs: [25_000, 70_000] as [number, number],
    duplicate: random() < (scenario.duplicateShare ?? 0),
    reconnect: random() < (scenario.reconnectShare ?? 0),
    barrier: scenario.evaluationBarrier ?? false,
  }));
  const arrived = new Set<number>();
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const participantEnv = {
    clock,
    token,
    request,
    deadline: scenario.deadlineMinutes * 60_000,
    barrier,
    arrivedAtBarrier: (index: number) => {
      arrived.add(index);
      if (arrived.size >= scenario.participants) release();
    },
  };

  // ---- Sampling the facilitator's dashboard and the coordinator ---------------------------
  const peaks = { active: 0, waiting: 0, queue: 0, inFlight: 0 };
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      try {
        const board = (await asCreator(`/api/studio/workshops/${workshop.id}/dashboard`)) as {
          participants: { active: number; waiting: number };
        };
        peaks.active = Math.max(peaks.active, board.participants.active);
        peaks.waiting = Math.max(peaks.waiting, board.participants.waiting);
      } catch {
        // A failed sample is skipped; the invariants below use the database itself.
      }
      const status = await core.status();
      peaks.queue = Math.max(
        peaks.queue,
        Object.values(status.queue).reduce((sum, n) => sum + n, 0),
      );
      peaks.inFlight = Math.max(peaks.inFlight, status.global.inFlight);
      await clock.sleep(30_000);
    }
  })();

  const results = await Promise.all(plans.map((plan) => runParticipant(plan, participantEnv)));

  if (scenario.facilitatorProcessing) {
    // The facilitator prepares the pending feedback from the dashboard (one step at a time).
    await asCreator(`/api/studio/workshops/${workshop.id}/controls`, 'POST', {
      action: 'release_evaluations',
    });
    for (let step = 0; step < scenario.participants * 4; step += 1) {
      const result = (await asCreator(
        `/api/studio/workshops/${workshop.id}/evaluations/process`,
        'POST',
      )) as { retryAfterMs: number; pending: number };
      if (result.retryAfterMs === 0) break;
      await clock.sleep(result.retryAfterMs);
    }
  }
  sampling = false;
  await sampler;
  const finalStatus = await core.status();

  // ---- Invariants, from the database itself --------------------------------------------------
  const invariants: Invariant[] = [];
  const check = (name: string, ok: boolean, detail: string) =>
    invariants.push({ name, ok, detail });

  const sessions = await db.query<{
    id: string;
    started_at: Date;
    ended_at: Date | null;
    last_activity_at: Date;
  }>(
    `select id, started_at, ended_at, last_activity_at from ngg_simulation.simulation_sessions
      where workshop_id = $1`,
    [workshop.id],
  );
  // Admission: never more conversations at once than the workshop allows.
  const events = sessions.flatMap((s) => [
    { at: new Date(s.started_at).getTime(), delta: 1 },
    { at: new Date(s.ended_at ?? s.last_activity_at).getTime(), delta: -1 },
  ]);
  events.sort((a, b) => a.at - b.at || a.delta - b.delta);
  let overlap = 0;
  let maxOverlap = 0;
  for (const event of events) {
    overlap += event.delta;
    maxOverlap = Math.max(maxOverlap, overlap);
  }
  check(
    'never_over_admitted',
    maxOverlap <= scenario.simultaneous,
    `most conversations at once: ${maxOverlap} (limit ${scenario.simultaneous})`,
  );
  // One session per participant, even after reconnections.
  const sessionIds = new Set(results.flatMap((r) => [...r.sessionIds]));
  const multi = results.filter((r) => r.sessionIds.size > 1).length;
  check(
    'one_session_per_participant',
    multi === 0 && sessions.length === sessionIds.size,
    `${sessions.length} sessions for ${results.filter((r) => r.sessionId).length} admitted participants; ${multi} with more than one`,
  );
  // Fair access: admitted in order of arrival. When several places free up at once, everyone
  // within that window is eligible and whoever's page asks first enters first, so a later
  // arrival may overtake by at most about one polling interval; a longer overtake is unfair.
  const tickets = await db.query<{ created_at: Date; admitted_at: Date | null }>(
    `select created_at, admitted_at from ngg_simulation.workshop_admissions
      where workshop_id = $1 and status = 'admitted' order by created_at, id`,
    [workshop.id],
  );
  let overtakes = 0;
  let longestOvertake = 0;
  let latestBefore = Number.NEGATIVE_INFINITY;
  for (const ticket of tickets) {
    if (!ticket.admitted_at) continue;
    const at = new Date(ticket.admitted_at).getTime();
    if (at < latestBefore) {
      overtakes += 1;
      longestOvertake = Math.max(longestOvertake, latestBefore - at);
    }
    latestBefore = Math.max(latestBefore, at);
  }
  // Database time is real time: convert to simulated seconds.
  const overtakeSeconds = Math.round((longestOvertake * clock.speed) / 100) / 10;
  check(
    'first_come_first_served',
    overtakeSeconds <= 60,
    `${overtakes} admissions within the same window out of strict order; longest overtake ${overtakeSeconds} s (limit 60 s)`,
  );
  // No invented text: every stored character reply came from a provider call that succeeded.
  const replies = await db.query<{ content: string }>(
    `select m.content from ngg_simulation.conversation_messages m
       join ngg_simulation.simulation_sessions s on s.id = m.session_id
      where s.workshop_id = $1 and m.speaker = 'character' and m.turn_number > 1`,
    [workshop.id],
  );
  const invented = replies.filter((r) => !providers.replies.has(r.content.trim())).length;
  check(
    'no_invented_replies',
    invented === 0,
    `${invented} stored replies without a provider reply`,
  );
  // Idempotency: no message stored twice, no message generated twice.
  const generated = new Map<string, number>();
  for (const call of providers.calls) {
    if (call.purpose === 'roleplay' && call.outcome === 'ok' && call.marker) {
      generated.set(call.marker, (generated.get(call.marker) ?? 0) + 1);
    }
  }
  const twiceMarkers = [...generated].filter(([, n]) => n > 1).map(([marker]) => marker);
  const twice = twiceMarkers.length;
  const examples = twiceMarkers
    .slice(0, 3)
    .map(
      (marker) =>
        `${marker}: ${providers.calls
          .filter((c) => c.marker === marker && c.outcome === 'ok')
          .map((c) => `${c.provider}@${Math.round(c.at / 1000)}s`)
          .join(', ')}`,
    )
    .join('; ');
  check(
    'no_duplicate_generation',
    twice === 0,
    `${twice} messages answered by more than one call${examples ? ` (${examples})` : ''}`,
  );
  const mismatches = results.reduce((sum, r) => sum + r.duplicateMismatches, 0);
  check(
    'duplicates_agree',
    mismatches === 0,
    `${mismatches} duplicate submissions got different replies`,
  );
  // One evaluation per session.
  const [evaluationRows] = await db.query<{ n: number; sessions: number }>(
    `select count(*)::int as n, count(distinct e.session_id)::int as sessions
       from ngg_simulation.evaluation_results e
       join ngg_simulation.simulation_sessions s on s.id = e.session_id
      where s.workshop_id = $1`,
    [workshop.id],
  );
  check(
    'one_evaluation_per_session',
    (evaluationRows?.n ?? 0) === (evaluationRows?.sessions ?? 0),
    `${evaluationRows?.n ?? 0} stored evaluations for ${evaluationRows?.sessions ?? 0} sessions`,
  );
  // The workshop never used more AI requests than its budget.
  const workshopRequests =
    finalStatus.totals.find((t) => t.key === `workshop-total:${workshop.id}`)?.count ?? null;
  check(
    'within_request_budget',
    workshopRequests === null || workshopRequests <= budget,
    `${workshopRequests ?? 'unknown'} requests (budget ${budget})`,
  );
  // Every participant is accounted for.
  check(
    'participants_accounted_for',
    results.every((r) => r.outcome !== 'unfinished'),
    `${results.filter((r) => r.outcome === 'unfinished').length} participants unaccounted for`,
  );

  // ---- Metrics ----------------------------------------------------------------------------
  const count = <K extends string>(values: readonly K[]) =>
    values.reduce<Record<string, number>>((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {});
  const turnLatencies = results.flatMap((r) => r.turnLatencies);
  const admissionWaits = results.flatMap((r) =>
    r.admittedAfterMs === null ? [] : [r.admittedAfterMs],
  );
  const feedbackLatencies = results.flatMap((r) =>
    r.feedbackLatencyMs === null ? [] : [r.feedbackLatencyMs],
  );
  const attempted = results.reduce((sum, r) => sum + r.turnsAttempted, 0);
  const stored = results.reduce((sum, r) => sum + r.turnsStored, 0);
  const providerTable: Record<string, Record<string, number>> = {};
  for (const call of providers.calls) {
    const key = `${call.provider} ${call.model} (${call.purpose})`;
    const row = (providerTable[key] ??= {});
    row[call.outcome] = (row[call.outcome] ?? 0) + 1;
  }
  const errors: Record<string, number> = {};
  for (const r of results) {
    for (const [code, n] of Object.entries(r.errors)) errors[code] = (errors[code] ?? 0) + n;
  }
  const round = (value: number | null, divisor: number) =>
    value === null ? null : Math.round((value / divisor) * 10) / 10;
  const complete = results.filter(
    (r) => r.outcome === 'completed' && r.turnsStored === scenario.turns && r.feedback === 'ready',
  ).length;

  return {
    id: scenario.id,
    title: scenario.title,
    speed: clock.speed,
    realSeconds: Math.round((Date.now() - realStart) / 100) / 10,
    simulatedMinutes: Math.round(clock.elapsed() / 6000) / 10,
    participants: scenario.participants,
    simultaneous: scenario.simultaneous,
    outcomes: {
      completed: 0,
      turned_away: 0,
      gave_up_waiting: 0,
      gave_up_turns: 0,
      unfinished: 0,
      ...count(results.map((r) => r.outcome)),
    },
    admitted: results.filter((r) => r.sessionId).length,
    admissionWait: {
      p50Minutes: round(percentile(admissionWaits, 50), 60_000),
      p95Minutes: round(percentile(admissionWaits, 95), 60_000),
      maxPosition: Math.max(0, ...results.flatMap((r) => r.positions)),
    },
    turns: {
      attempted,
      stored,
      successRate: attempted === 0 ? 0 : Math.round((stored / attempted) * 1000) / 1000,
    },
    turnLatency: {
      p50Seconds: round(percentile(turnLatencies, 50), 1000),
      p95Seconds: round(percentile(turnLatencies, 95), 1000),
    },
    waitNotices: {
      total: results.reduce((sum, r) => sum + r.waitNotices, 0),
      participants: results.filter((r) => r.waitNotices > 0).length,
    },
    feedback: {
      ready: 0,
      deferred: 0,
      cancelled: 0,
      pending: 0,
      failed: 0,
      none: 0,
      ...count(results.map((r) => r.feedback)),
    },
    feedbackLatency: {
      p50Minutes: round(percentile(feedbackLatencies, 50), 60_000),
      p95Minutes: round(percentile(feedbackLatencies, 95), 60_000),
    },
    completionRate: Math.round((complete / scenario.participants) * 1000) / 1000,
    providers: providerTable,
    coordinator: { maxQueue: peaks.queue, maxInFlight: peaks.inFlight, workshopRequests },
    peaks: { active: peaks.active, waiting: peaks.waiting },
    apiRequests: {
      total: apiRequests,
      perParticipant: Math.round((apiRequests / scenario.participants) * 10) / 10,
    },
    database: {
      transactions: stats.transactions,
      queries: stats.queries,
      waitP50Ms: percentile(stats.waits, 50),
      waitP95Ms: percentile(stats.waits, 95),
      holdP95Ms: percentile(stats.holds, 95),
    },
    errors,
    invariants,
  };
}

const REPORT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'reports');

/** Writes one scenario's report as JSON (git-ignored). */
export async function writeReport(report: ScenarioReport): Promise<void> {
  await mkdir(REPORT_DIR, { recursive: true });
  await writeFile(join(REPORT_DIR, `${report.id}.json`), `${JSON.stringify(report, null, 2)}\n`);
}

/** Every report in the folder, in scenario order (a single scenario can be run again). */
export async function readReports(order: readonly string[]): Promise<ScenarioReport[]> {
  await mkdir(REPORT_DIR, { recursive: true });
  const files = (await readdir(REPORT_DIR)).filter((name) => name.endsWith('.json'));
  const reports = await Promise.all(
    files.map(
      async (name) => JSON.parse(await readFile(join(REPORT_DIR, name), 'utf8')) as ScenarioReport,
    ),
  );
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  return reports.sort((a, b) => rank(a.id) - rank(b.id));
}

/** A Markdown summary of the reports. */
export async function writeSummary(reports: readonly ScenarioReport[]): Promise<void> {
  const rows = reports.map((r) =>
    [
      r.id,
      r.participants,
      r.simultaneous,
      `${Math.round(r.completionRate * 100)}%`,
      `${Math.round(r.turns.successRate * 100)}%`,
      r.turnLatency.p50Seconds ?? '—',
      r.turnLatency.p95Seconds ?? '—',
      r.waitNotices.participants,
      `${r.feedback.ready}/${r.participants}`,
      r.feedbackLatency.p95Minutes ?? '—',
      r.admissionWait.p95Minutes ?? '—',
      r.coordinator.maxQueue,
      r.database.waitP95Ms ?? '—',
      r.invariants.every((i) => i.ok) ? 'pass' : 'FAIL',
    ].join(' | '),
  );
  const text = [
    `# Load test results (deterministic simulated providers)`,
    '',
    `Generated ${new Date().toISOString()}. Time factor ${reports[0]?.speed ?? '?'}: simulated minutes run that many times faster. These are mock results: they validate behaviour under load and show relative limits; they are not production capacity.`,
    '',
    '| Scenario | Participants | Simultaneous | Complete | Turn success | Turn p50 s | Turn p95 s | Saw waiting | Feedback ready | Feedback p95 min | Admission p95 min | Max AI queue | DB wait p95 ms (real) | Invariants |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map((row) => `| ${row} |`),
    '',
  ].join('\n');
  await mkdir(REPORT_DIR, { recursive: true });
  await writeFile(join(REPORT_DIR, 'summary.md'), text);
}
