import type {
  CapacityConstraint,
  CapacityConstraintId,
  CapacityEstimate,
  CapacityRequest,
  CapacityWarning,
  ConversationMessage,
  Measurement,
  ModelCapacity,
  SimulationDefinition,
} from '@ngg/shared';
import type { CoordinatorStatus } from '../ai/coordinator/core';
import { estimateTokens } from '../ai/router';
import type { AiSettings, ModelProfile } from '../ai/settings';
import { compileTurn } from '../engines/compiler';
import { buildEvaluationRequest } from '../engines/evaluation';
import { initialState } from '../engines/state';

/**
 * Workshop capacity estimate (Phase 9). Conservative by construction, and honest about where
 * each figure comes from:
 *
 * - configured: NGG's own ceilings per model and provider (AI_MODELS, settings), the platform
 *   limits and the database limits in app_limits. They are ceilings, not promises: the
 *   providers' free tiers can be lower on the day, and other traffic shares them.
 * - observed: today's use, latency and health from the coordinator's live counters.
 * - measured: recorded test runs (MEASUREMENTS below, with dates).
 * - estimated: everything computed from the above.
 *
 * The usable share of the configured ceilings is SAFETY_FACTOR, never all of it: bursts,
 * retries and failover, other workshops and rehearsals, and differences between NGG's token
 * estimate and the providers' counting all eat into it. The sum of nominal quotas is not a
 * capacity, and the result is labelled as an estimate everywhere it is shown.
 */

export const SAFETY_FACTOR = 0.6;
/** Retries and failover on dialogue turns, and the occasional second evaluation run. */
export const DIALOGUE_RETRY_ALLOWANCE = 0.15;
export const EVALUATION_RETRY_ALLOWANCE = 0.3;
/** Latency assumed for a model the coordinator has not observed yet (seconds, conservative). */
const ASSUMED_LATENCY_SECONDS = 10;
/** A participant rarely sends more than one message a minute (reading and typing). */
const MAX_TURNS_PER_MINUTE = 1;
/** Coordinator requests per AI call (reserve and commit), plus status and job calls. */
const COORDINATOR_CALLS_PER_REQUEST = 3;
/** Cloudflare Durable Objects on the Workers Free plan: requests a day (verify in the dashboard). */
const DURABLE_OBJECT_DAILY_REQUESTS = 100_000;
/**
 * Database statements per participant message, including joining, ending and checking for
 * feedback (load tests, 2026-11-28: about 430 per participant at 10 participants and 920 at 30
 * with 6 messages each; waiting and feedback polling add more).
 */
const DATABASE_QUERIES_PER_MESSAGE = 150;
/** Hyperdrive on the Workers Free plan: queries a day (docs/MANUAL_ACTIONS.md, C2). */
const HYPERDRIVE_DAILY_QUERIES = 100_000;
/** API requests one participant makes in a busy minute: a turn, a resume, feedback checks. */
const SESSION_REQUESTS_PER_MINUTE = 6;
/** Evaluation shares of a model (coordinator headroom). */
const SHARE = { dialogue: 1, evaluation: 0.8 } as const;

/** Recorded measurements (Phase 7 benchmark, approved runs, fictional content). */
export const MEASUREMENTS: readonly Measurement[] = [
  {
    id: 'roleplay_input_tokens_groq',
    value: 2700,
    unit: 'tokens',
    measuredAt: '2026-11-28',
  },
  {
    id: 'roleplay_turn_rate_groq',
    value: 1,
    unit: 'turns_per_minute',
    measuredAt: '2026-11-28',
  },
];

export interface DatabaseLimits {
  maxConcurrentSessions: number;
  maxConcurrentSessionsPerOrg: number;
  maxSessionsPerOrgPerDay: number;
  requestsPerMinutePerSession: number;
  /** New sessions per minute through one link: bounds how fast a workshop fills. */
  linkRedemptionsPerMinute: number;
}

export interface CapacityInputs {
  request: CapacityRequest;
  /** The version's character projection (for the role-play prompt size). */
  character: SimulationDefinition;
  /** The version's evaluator projection (for the evaluation prompt size). */
  evaluator: SimulationDefinition;
  settings: AiSettings;
  /** The models the gateway can use (approved, with credentials, in the provider order). */
  models: readonly ModelProfile[];
  coordinator: CoordinatorStatus | null;
  database: DatabaseLimits | null;
  live: boolean;
  now: Date;
}

// Typical message lengths in a Hebrew practice conversation (characters).
const LEARNER_MESSAGE = 'א'.repeat(140);
const CHARACTER_MESSAGE = 'ב'.repeat(220);

/** A representative conversation of `turns` exchanges, for prompt sizing. */
function sampleTranscript(opening: string, turns: number): ConversationMessage[] {
  const messages: ConversationMessage[] = [{ role: 'character', content: opening }];
  for (let i = 0; i < turns; i += 1) {
    messages.push({ role: 'learner', content: LEARNER_MESSAGE });
    messages.push({ role: 'character', content: CHARACTER_MESSAGE });
  }
  return messages;
}

/** Input tokens of a late turn (the history window is full) and its reply budget. */
export function turnSize(definition: SimulationDefinition, turns: number) {
  const history = sampleTranscript(definition.character.openingMessage, Math.max(0, turns - 1));
  const compiled = compileTurn({
    definition,
    state: initialState(definition),
    history,
    message: LEARNER_MESSAGE,
    turn: { index: turns, max: turns, minutesLeft: null },
    knowledge: [],
    canary: 'ngg-canary-00000000',
  });
  return {
    inputTokens: compiled.stats.estimatedInputTokens,
    outputTokens: compiled.maxOutputTokens,
  };
}

/** Input tokens of an evaluation of a full conversation, and its output budget. */
export function evaluationSize(definition: SimulationDefinition, turns: number) {
  const request = buildEvaluationRequest(
    { id: 'capacity', definition },
    sampleTranscript(definition.character.openingMessage, turns),
    'ngg-canary-00000000',
    { completion: { reason: 'turn_limit', outcome: null } },
  );
  return { inputTokens: estimateTokens(request.messages), outputTokens: request.maxOutputTokens };
}

const outputReserve = (profile: ModelProfile, requested: number) =>
  Math.min(requested, profile.maxOutputTokens) + (profile.reasoningTokens ?? 0);

const minOf = (...values: (number | null | undefined)[]) =>
  Math.min(...values.map((v) => (v === null || v === undefined ? Number.POSITIVE_INFINITY : v)));

export function estimateCapacity(inputs: CapacityInputs): CapacityEstimate {
  const { request, settings, coordinator, database } = inputs;
  const turns = Math.min(request.maxTurns, inputs.character.advanced.maxTurns ?? request.maxTurns);
  const simultaneous = Math.min(request.maxSimultaneous, request.expectedParticipants);
  const participants = request.expectedParticipants;

  const turn = turnSize(inputs.character, turns);
  const evaluation = evaluationSize(inputs.evaluator, turns);
  const observedOf = (key: string) => coordinator?.models.find((m) => m.modelKey === key) ?? null;

  // A model that serves both purposes has one quota: it is shared between conversation turns
  // and evaluations in proportion to the demand (never counted twice). Per minute, only when
  // the two can coincide; per day, always.
  const evaluationPeakPerMinute =
    request.evaluationTiming === 'immediate'
      ? simultaneous
      : request.evaluationTiming === 'after_dialogue'
        ? Math.ceil(simultaneous / 4)
        : 0;
  const minuteShare =
    evaluationPeakPerMinute === 0
      ? null
      : {
          dialogue: simultaneous / (simultaneous + evaluationPeakPerMinute),
          evaluation: evaluationPeakPerMinute / (simultaneous + evaluationPeakPerMinute),
        };
  const dayUnits = {
    dialogue: turns * (1 + DIALOGUE_RETRY_ALLOWANCE),
    evaluation: 1 + EVALUATION_RETRY_ALLOWANCE,
  };
  const dayShare = {
    dialogue: dayUnits.dialogue / (dayUnits.dialogue + dayUnits.evaluation),
    evaluation: dayUnits.evaluation / (dayUnits.dialogue + dayUnits.evaluation),
  };
  const supplyOf = new Map<string, SupplyFigures>();

  // ---- Supply per model --------------------------------------------------------------------
  const roleplayModels = inputs.models.filter((m) => m.purposes.includes('roleplay'));
  const evaluationModels = inputs.models.filter((m) => m.purposes.includes('evaluation'));
  const models: ModelCapacity[] = [];
  const perMinuteByProvider = new Map<string, { dialogue: number; evaluation: number }>();

  for (const profile of inputs.models) {
    const observed = observedOf(profile.key);
    const available =
      observed === null ||
      (observed.circuit !== 'open' && (observed.cooldownUntil ?? 0) <= (coordinator?.now ?? 0));
    const latencySeconds =
      (observed?.latencyP95Ms ?? observed?.latencyP50Ms ?? ASSUMED_LATENCY_SECONDS * 1000) / 1000;
    const { limits } = profile;
    const rate = (tokensPerRequest: number, share: number) => {
      const tooLarge =
        (limits.tpm !== undefined && tokensPerRequest > limits.tpm * share) ||
        (limits.tpd !== undefined && tokensPerRequest > limits.tpd);
      if (tooLarge || !available) return { perMinute: 0, today: 0, tooLarge };
      const perMinute = minOf(
        limits.rpm === undefined ? null : limits.rpm * share,
        limits.tpm === undefined ? null : (limits.tpm * share) / tokensPerRequest,
        limits.concurrency === undefined ? null : (limits.concurrency * 60) / latencySeconds,
      );
      const dayRequestsLeft =
        limits.rpd === undefined
          ? null
          : Math.max(0, limits.rpd - (observed?.used.dayRequests ?? 0));
      const dayTokensLeft =
        limits.tpd === undefined
          ? null
          : Math.max(0, limits.tpd - (observed?.used.dayTokens ?? 0)) / tokensPerRequest;
      const today = minOf(dayRequestsLeft, dayTokensLeft);
      return {
        perMinute: Number.isFinite(perMinute) ? perMinute * SAFETY_FACTOR : 0,
        today: Number.isFinite(today) ? Math.floor(today * SAFETY_FACTOR) : 0,
        tooLarge: false,
      };
    };
    const purposes = profile.purposes.filter(
      (p): p is 'roleplay' | 'evaluation' => p === 'roleplay' || p === 'evaluation',
    );
    const dialogue = purposes.includes('roleplay')
      ? rate(turn.inputTokens + outputReserve(profile, turn.outputTokens), SHARE.dialogue)
      : null;
    const assess = purposes.includes('evaluation')
      ? rate(
          evaluation.inputTokens + outputReserve(profile, evaluation.outputTokens),
          SHARE.evaluation,
        )
      : null;
    const shared = Boolean(dialogue && assess && !dialogue.tooLarge && !assess.tooLarge);
    if (shared && dialogue && assess) {
      if (minuteShare) {
        dialogue.perMinute *= minuteShare.dialogue;
        assess.perMinute *= minuteShare.evaluation;
      }
      dialogue.today = Math.floor(dialogue.today * dayShare.dialogue);
      assess.today = Math.floor(assess.today * dayShare.evaluation);
    }
    const providerTotals = perMinuteByProvider.get(profile.provider) ?? {
      dialogue: 0,
      evaluation: 0,
    };
    providerTotals.dialogue += dialogue?.perMinute ?? 0;
    providerTotals.evaluation += assess?.perMinute ?? 0;
    perMinuteByProvider.set(profile.provider, providerTotals);

    const percentileOf = (value: number | null | undefined) =>
      value === null || value === undefined ? null : Math.round(value);
    models.push({
      modelKey: profile.key,
      provider: profile.provider,
      label: profile.label ?? profile.model,
      purposes,
      configured: {
        rpm: limits.rpm ?? null,
        rpd: limits.rpd ?? null,
        tpm: limits.tpm ?? null,
        tpd: limits.tpd ?? null,
        concurrency: limits.concurrency ?? null,
      },
      observed: observed
        ? {
            dayRequests: observed.used.dayRequests,
            dayTokens: observed.used.dayTokens,
            latencyP50Ms: percentileOf(observed.latencyP50Ms),
            latencyP95Ms: percentileOf(observed.latencyP95Ms),
            failureRate: observed.lastHour.failureRate,
            available,
          }
        : null,
      estimated: {
        // Without a per-minute split the two purposes use the same quota at different times.
        requestsPerMinute: round1(
          shared && !minuteShare
            ? Math.max(dialogue?.perMinute ?? 0, assess?.perMinute ?? 0)
            : (dialogue?.perMinute ?? 0) + (assess?.perMinute ?? 0),
        ),
        requestsToday: (dialogue?.today ?? 0) + (assess?.today ?? 0),
        tooLarge: Boolean(dialogue?.tooLarge || assess?.tooLarge),
      },
    });
    // Per-purpose figures for the totals below.
    supplyOf.set(profile.key, {
      dialoguePerMinute: dialogue?.perMinute ?? 0,
      dialogueToday: dialogue?.today ?? 0,
      evaluationPerMinute: assess?.perMinute ?? 0,
      evaluationToday: assess?.today ?? 0,
      evaluationTooLarge: assess?.tooLarge ?? false,
    });
  }

  // A provider's own ceilings cap the sum of its models.
  let dialoguePerMinute = 0;
  let evaluationPerMinute = 0;
  for (const [provider, totals] of perMinuteByProvider) {
    const limits = settings.providerLimits[provider as keyof typeof settings.providerLimits];
    const cap = limits?.rpm === undefined ? Number.POSITIVE_INFINITY : limits.rpm * SAFETY_FACTOR;
    const sum = totals.dialogue + totals.evaluation;
    const scale = sum > cap ? cap / sum : 1;
    dialoguePerMinute += totals.dialogue * scale;
    evaluationPerMinute += totals.evaluation * scale;
  }
  const sumOf = (field: keyof SupplyFigures) =>
    [...supplyOf.values()].reduce((sum, s) => sum + Number(s[field]), 0);
  const dialogueToday = sumOf('dialogueToday');
  const evaluationToday = sumOf('evaluationToday');

  // ---- Demand ------------------------------------------------------------------------------
  const turnsPerMinute = Math.min(MAX_TURNS_PER_MINUTE, turns / request.expectedDurationMinutes);
  const averageRequestsPerMinute = simultaneous * turnsPerMinute;
  // Synchronised start: every active participant's first message lands in the same minute.
  const peakRequestsPerMinute = simultaneous * MAX_TURNS_PER_MINUTE;
  const dialogueRequests = participants * turns;
  const evaluationRequests = participants;
  const dialogueWithRetries = Math.ceil(dialogueRequests * (1 + DIALOGUE_RETRY_ALLOWANCE));
  const evaluationWithRetries = Math.ceil(evaluationRequests * (1 + EVALUATION_RETRY_ALLOWANCE));
  const totalRequests = dialogueWithRetries + evaluationWithRetries;
  const maxOutput = (list: readonly ModelProfile[], requested: number) =>
    list.reduce((max, m) => Math.max(max, outputReserve(m, requested)), 0);
  const turnOutput = maxOutput(roleplayModels, turn.outputTokens) || turn.outputTokens;
  const evaluationOutput =
    maxOutput(evaluationModels, evaluation.outputTokens) || evaluation.outputTokens;
  const inputTokens =
    dialogueRequests * turn.inputTokens + evaluationRequests * evaluation.inputTokens;
  const outputTokens = dialogueRequests * turnOutput + evaluationRequests * evaluationOutput;

  // ---- Constraints -------------------------------------------------------------------------
  const latencies = models
    .flatMap((m) => (m.observed?.latencyP95Ms ? [m.observed.latencyP95Ms / 1000] : []))
    .filter((v) => v > 0);
  const latencySeconds = latencies.length > 0 ? Math.max(...latencies) : ASSUMED_LATENCY_SECONDS;
  const globalUsed = coordinator?.global.dayRequests ?? 0;
  const workshopUnits = turns * (1 + DIALOGUE_RETRY_ALLOWANCE) + (1 + EVALUATION_RETRY_ALLOWANCE);
  const constraints: CapacityConstraint[] = [];
  const add = (
    id: CapacityConstraintId,
    demand: number,
    limit: number | null,
    source: CapacityConstraint['source'],
  ) =>
    constraints.push({
      id,
      demand: round1(demand),
      limit: limit === null ? null : round1(Math.max(0, limit)),
      source,
      exceeded: limit !== null && demand > limit,
    });

  add('dialogue_per_minute', peakRequestsPerMinute, dialoguePerMinute, 'estimated');
  if (request.evaluationTiming !== 'manual') {
    add('evaluation_per_minute', evaluationPeakPerMinute, evaluationPerMinute, 'estimated');
  }
  add('dialogue_today', dialogueWithRetries, dialogueToday, 'estimated');
  add('evaluation_today', evaluationWithRetries, evaluationToday, 'estimated');
  add(
    'global_concurrency',
    (peakRequestsPerMinute * latencySeconds) / 60,
    settings.globalConcurrency,
    'configured',
  );
  add(
    'global_daily_requests',
    totalRequests,
    settings.dailyRequestLimit - globalUsed,
    'configured',
  );
  // Participant turns are also charged to the workshop's daily budget (AI_WORKSHOP_DAILY_LIMIT).
  add('workshop_daily_budget', dialogueWithRetries, settings.workshopDailyLimit, 'configured');
  add('workshop_request_budget', totalRequests, request.requestBudget, 'configured');
  if (database) {
    add(
      'database_concurrent_sessions',
      simultaneous,
      Math.min(database.maxConcurrentSessions, database.maxConcurrentSessionsPerOrg),
      'configured',
    );
    add('database_sessions_per_day', participants, database.maxSessionsPerOrgPerDay, 'configured');
    add(
      'session_request_rate',
      SESSION_REQUESTS_PER_MINUTE,
      database.requestsPerMinutePerSession,
      'configured',
    );
    // Everyone arriving in the same minute: the rest are admitted over the following minutes.
    add(
      'link_admissions_per_minute',
      simultaneous,
      database.linkRedemptionsPerMinute,
      'configured',
    );
  }
  add(
    'database_daily_queries',
    participants * turns * DATABASE_QUERIES_PER_MESSAGE,
    HYPERDRIVE_DAILY_QUERIES,
    'configured',
  );
  add(
    'coordinator_daily_requests',
    totalRequests * COORDINATOR_CALLS_PER_REQUEST,
    DURABLE_OBJECT_DAILY_REQUESTS,
    'configured',
  );

  // ---- Conservative capacity ---------------------------------------------------------------
  const dbSimultaneous = database
    ? Math.min(database.maxConcurrentSessions, database.maxConcurrentSessionsPerOrg)
    : Number.POSITIVE_INFINITY;
  const simultaneousLimits: [CapacityConstraintId, number][] = [
    ['dialogue_per_minute', dialoguePerMinute / MAX_TURNS_PER_MINUTE],
    ['global_concurrency', (settings.globalConcurrency * 60) / latencySeconds],
    ['database_concurrent_sessions', dbSimultaneous],
  ];
  const todayLimits: [CapacityConstraintId, number][] = [
    ['dialogue_today', dialogueToday / (turns * (1 + DIALOGUE_RETRY_ALLOWANCE))],
    ['evaluation_today', evaluationToday / (1 + EVALUATION_RETRY_ALLOWANCE)],
    ['global_daily_requests', (settings.dailyRequestLimit - globalUsed) / workshopUnits],
    [
      'workshop_daily_budget',
      settings.workshopDailyLimit / (turns * (1 + DIALOGUE_RETRY_ALLOWANCE)),
    ],
    ['workshop_request_budget', request.requestBudget / workshopUnits],
    [
      'database_sessions_per_day',
      database ? database.maxSessionsPerOrgPerDay : Number.POSITIVE_INFINITY,
    ],
    ['database_daily_queries', HYPERDRIVE_DAILY_QUERIES / (turns * DATABASE_QUERIES_PER_MESSAGE)],
  ];
  const smallest = (list: [CapacityConstraintId, number][]) =>
    list.reduce((min, entry) => (entry[1] < min[1] ? entry : min));
  const [simultaneousBinding, simultaneousCapacity] = smallest(simultaneousLimits);
  const [todayBinding, todayCapacity] = smallest(todayLimits);
  const simultaneousParticipants = Math.max(0, Math.floor(simultaneousCapacity));
  const participantsToday = Math.max(0, Math.floor(todayCapacity));
  const binding =
    simultaneousParticipants < simultaneous
      ? simultaneousBinding
      : participantsToday < participants
        ? todayBinding
        : null;

  // ---- Verdict and warnings ----------------------------------------------------------------
  const exceeded = constraints.some((c) => c.exceeded);
  const tight = constraints.some((c) => c.limit !== null && c.demand > c.limit * 0.8);
  const warnings = new Set<CapacityWarning>();
  if (!inputs.live) warnings.add('demo_mode');
  if (inputs.live && !coordinator) warnings.add('no_coordinator');
  if (models.some((m) => m.observed && !m.observed.available)) warnings.add('model_unavailable');
  if (evaluationModels.length === 0) warnings.add('no_evaluation_model');
  else if (
    models.filter((m) => m.purposes.includes('evaluation')).every((m) => m.estimated.tooLarge)
  )
    warnings.add('evaluation_too_large');
  if (peakRequestsPerMinute > dialoguePerMinute * 0.8) warnings.add('synchronized_start');
  if (request.evaluationTiming === 'immediate' && evaluationPeakPerMinute > evaluationPerMinute)
    warnings.add('simultaneous_completion');
  const dialogueProviders = new Set(
    models
      .filter((m) => m.purposes.includes('roleplay') && m.estimated.requestsPerMinute > 0)
      .map((m) => m.provider),
  );
  if (dialogueProviders.size <= 1) warnings.add('single_provider');
  if (simultaneous > dbSimultaneous) warnings.add('database_limit');
  if (database && simultaneous > database.linkRedemptionsPerMinute) warnings.add('slow_admission');
  if (totalRequests > request.requestBudget) warnings.add('budget_too_small');
  if (dialogueWithRetries > dialogueToday || evaluationWithRetries > evaluationToday)
    warnings.add('daily_allowance_low');

  return {
    generatedAt: inputs.now.toISOString(),
    demand: {
      averageRequestsPerMinute: round1(averageRequestsPerMinute),
      peakRequestsPerMinute: round1(peakRequestsPerMinute),
      evaluationPeakPerMinute: round1(evaluationPeakPerMinute),
      dialogueRequests,
      evaluationRequests,
      totalRequests,
      inputTokens,
      outputTokens,
      perTurn: { inputTokens: turn.inputTokens, outputTokens: turnOutput },
      perEvaluation: { inputTokens: evaluation.inputTokens, outputTokens: evaluationOutput },
    },
    supply: {
      dialoguePerMinute: round1(dialoguePerMinute),
      evaluationPerMinute: round1(evaluationPerMinute),
      dialogueToday,
      evaluationToday,
      safetyFactor: SAFETY_FACTOR,
    },
    models,
    constraints,
    capacity: { simultaneousParticipants, participantsToday, binding },
    verdict: exceeded ? 'exceeds' : tight ? 'tight' : 'fits',
    warnings: [...warnings],
    measurements: [...MEASUREMENTS],
  };
}

interface SupplyFigures {
  dialoguePerMinute: number;
  dialogueToday: number;
  evaluationPerMinute: number;
  evaluationToday: number;
  evaluationTooLarge: boolean;
}

function round1(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : 0;
}
