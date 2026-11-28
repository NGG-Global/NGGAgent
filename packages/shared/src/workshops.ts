import { z } from 'zod';

/**
 * Workshop Mode (Phase 9): a facilitated session of many participants on one published
 * simulation version, with admission control, evaluation scheduling and capacity planning.
 * Creator side only, except `AdmissionStatusSchema`, which participants receive while they
 * wait to be admitted.
 */

export const WORKSHOP_LIMITS = {
  nameMax: 160,
  participantsMax: 500,
  simultaneousMax: 500,
  durationMin: 5,
  durationMax: 240,
  turnsMin: 2,
  turnsMax: 60,
  rateMax: 60,
  admitMax: 50,
  budgetMin: 10,
  budgetMax: 100_000,
  /** The longest a workshop stays open for admissions. */
  expiryDaysMax: 30,
} as const;

/** How waiting participants are let in. */
export const AdmissionPolicySchema = z.enum([
  /** As soon as a slot is free, in order of arrival. */
  'open',
  /** At most `admissionRatePerMinute` new participants a minute, in order of arrival. */
  'gradual',
  /** Only as many as the facilitator admits, in order of arrival. */
  'manual',
]);
export type AdmissionPolicy = z.infer<typeof AdmissionPolicySchema>;

/** When feedback is prepared. */
export const EvaluationTimingSchema = z.enum([
  'immediate',
  /** Once active conversations in the workshop drop to a quarter of the simultaneous limit. */
  'after_dialogue',
  /** When the facilitator starts evaluation processing. */
  'manual',
]);
export type EvaluationTiming = z.infer<typeof EvaluationTimingSchema>;

export const WorkshopStatusSchema = z.enum(['planned', 'open', 'closed', 'cancelled']);
export type WorkshopStatus = z.infer<typeof WorkshopStatusSchema>;

const int = (min: number, max: number) => z.number().int().min(min).max(max);

const WorkshopConfigFields = {
  name: z.string().trim().min(1).max(WORKSHOP_LIMITS.nameMax),
  versionId: z.uuid(),
  expectedParticipants: int(1, WORKSHOP_LIMITS.participantsMax),
  /** The most participants in a conversation at the same time. */
  maxSimultaneous: int(1, WORKSHOP_LIMITS.simultaneousMax),
  /** Expected length of one conversation, in minutes. */
  expectedDurationMinutes: int(WORKSHOP_LIMITS.durationMin, WORKSHOP_LIMITS.durationMax),
  /** Participant messages per conversation (at most the version's own limit). */
  maxTurns: int(WORKSHOP_LIMITS.turnsMin, WORKSHOP_LIMITS.turnsMax),
  admissionPolicy: AdmissionPolicySchema,
  admissionRatePerMinute: int(1, WORKSHOP_LIMITS.rateMax),
  evaluationTiming: EvaluationTimingSchema,
  startsAt: z.iso.datetime(),
  /** After this time no one is admitted; conversations already running may finish. */
  endsAt: z.iso.datetime(),
  /** All AI requests of the workshop (conversation turns, evaluations and their retries). */
  requestBudget: int(WORKSHOP_LIMITS.budgetMin, WORKSHOP_LIMITS.budgetMax),
};

export const WorkshopConfigSchema = z.strictObject(WorkshopConfigFields).superRefine((c, ctx) => {
  if (c.maxSimultaneous > c.expectedParticipants) {
    ctx.addIssue({
      code: 'custom',
      path: ['maxSimultaneous'],
      message: 'more_than_participants',
    });
  }
  const starts = Date.parse(c.startsAt);
  const ends = Date.parse(c.endsAt);
  if (!(ends > starts)) {
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'before_start' });
  } else if (ends - starts > WORKSHOP_LIMITS.expiryDaysMax * 86_400_000) {
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'too_long' });
  }
});
export type WorkshopConfig = z.infer<typeof WorkshopConfigSchema>;

export const WorkshopSchema = z.strictObject({
  id: z.uuid(),
  organizationId: z.uuid(),
  status: WorkshopStatusSchema,
  ...WorkshopConfigFields,
  simulationId: z.uuid(),
  simulationTitle: z.string(),
  version: z.number().int().min(1),
  /** The version's own turn limit; the workshop's is never higher. */
  versionMaxTurns: z.number().int().min(1),
  admissionPaused: z.boolean(),
  /** Manual admission: how many more participants may be let in. */
  admitQuota: z.number().int().min(0),
  evaluationsPaused: z.boolean(),
  evaluationsReleasedAt: z.iso.datetime().nullable(),
  openedAt: z.iso.datetime().nullable(),
  closedAt: z.iso.datetime().nullable(),
  /** The participant link of the workshop, if one was created (its address is shown once). */
  link: z
    .strictObject({
      id: z.uuid(),
      /** `unavailable`: the simulation was unpublished. */
      status: z.enum(['active', 'revoked', 'expired', 'exhausted', 'unavailable']),
      sessionsStarted: z.number().int().min(0),
      requiresCode: z.boolean(),
      requireSignIn: z.boolean(),
    })
    .nullable(),
  createdAt: z.iso.datetime(),
});
export type Workshop = z.infer<typeof WorkshopSchema>;

export const WorkshopListSchema = z.strictObject({ workshops: z.array(WorkshopSchema) });
export type WorkshopList = z.infer<typeof WorkshopListSchema>;

/** A published version a workshop can use (the creator's organisations only). */
export const WorkshopVersionOptionSchema = z.strictObject({
  organizationId: z.uuid(),
  simulationId: z.uuid(),
  simulationTitle: z.string(),
  versionId: z.uuid(),
  version: z.number().int().min(1),
  maxTurns: z.number().int().min(1),
  estimatedMinutes: z.number().int().min(1),
  publishedAt: z.iso.datetime().nullable(),
});
export type WorkshopVersionOption = z.infer<typeof WorkshopVersionOptionSchema>;
export const WorkshopVersionListSchema = z.strictObject({
  versions: z.array(WorkshopVersionOptionSchema),
});
export type WorkshopVersionList = z.infer<typeof WorkshopVersionListSchema>;

export const CreateWorkshopRequestSchema = z.strictObject({
  organizationId: z.uuid(),
  config: WorkshopConfigSchema,
});
export type CreateWorkshopRequest = z.infer<typeof CreateWorkshopRequestSchema>;

/** Facilitator controls. Every action is audited; none shortens a conversation in progress. */
export const WorkshopControlSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('open') }),
  z.strictObject({ action: z.literal('pause_admissions') }),
  z.strictObject({ action: z.literal('resume_admissions') }),
  /** No more admissions; conversations in progress may finish. */
  z.strictObject({ action: z.literal('close') }),
  z.strictObject({ action: z.literal('admit'), count: int(1, WORKSHOP_LIMITS.admitMax) }),
  z.strictObject({
    action: z.literal('set_simultaneous'),
    value: int(1, WORKSHOP_LIMITS.simultaneousMax),
  }),
  z.strictObject({ action: z.literal('set_rate'), value: int(1, WORKSHOP_LIMITS.rateMax) }),
  z.strictObject({
    action: z.literal('set_budget'),
    value: int(WORKSHOP_LIMITS.budgetMin, WORKSHOP_LIMITS.budgetMax),
  }),
  z.strictObject({ action: z.literal('defer_evaluations') }),
  z.strictObject({ action: z.literal('resume_evaluations') }),
  /** Starts evaluation processing now (manual timing, or before dialogue demand decreases). */
  z.strictObject({ action: z.literal('release_evaluations') }),
  /** Participants still waiting to be admitted are told the workshop is full. */
  z.strictObject({ action: z.literal('cancel_waiting') }),
  /** Feedback not yet prepared is not prepared (all pending, or the listed sessions). */
  z.strictObject({
    action: z.literal('cancel_evaluations'),
    sessionIds: z.array(z.uuid()).max(500).optional(),
  }),
]);
export type WorkshopControl = z.infer<typeof WorkshopControlSchema>;

/** Options for a workshop's participant link (an empty body keeps the defaults). */
export const CreateWorkshopLinkRequestSchema = z.strictObject({
  accessCode: z.boolean().default(false),
  requireSignIn: z.boolean().default(false),
});
export type CreateWorkshopLinkRequest = z.input<typeof CreateWorkshopLinkRequestSchema>;

export const CreatedWorkshopLinkSchema = z.strictObject({
  url: z.string(),
  workshop: WorkshopSchema,
  /** The access code, when the link has one: shown once, only a salted hash is stored. */
  accessCode: z.string().nullable(),
});
export type CreatedWorkshopLink = z.infer<typeof CreatedWorkshopLinkSchema>;

// ---------------------------------------------------------------------------------------------
// Capacity estimate
// ---------------------------------------------------------------------------------------------

export const CapacityRequestSchema = z.strictObject({
  versionId: WorkshopConfigFields.versionId,
  expectedParticipants: WorkshopConfigFields.expectedParticipants,
  maxSimultaneous: WorkshopConfigFields.maxSimultaneous,
  expectedDurationMinutes: WorkshopConfigFields.expectedDurationMinutes,
  maxTurns: WorkshopConfigFields.maxTurns,
  evaluationTiming: WorkshopConfigFields.evaluationTiming,
  requestBudget: WorkshopConfigFields.requestBudget,
});
export type CapacityRequest = z.infer<typeof CapacityRequestSchema>;

const nullableInt = z.number().int().min(0).nullable();

/**
 * Where a figure comes from. Kept apart on purpose: configured ceilings are NGG's own limits,
 * observed values come from the coordinator's live counters, measured values from recorded test
 * runs, and estimates are computed from the others. None of them is a guarantee.
 */
export const FigureSourceSchema = z.enum(['configured', 'observed', 'measured', 'estimated']);
export type FigureSource = z.infer<typeof FigureSourceSchema>;

export const ModelCapacitySchema = z.strictObject({
  modelKey: z.string(),
  provider: z.string(),
  label: z.string(),
  purposes: z.array(z.enum(['roleplay', 'evaluation'])),
  configured: z.strictObject({
    rpm: nullableInt,
    rpd: nullableInt,
    tpm: nullableInt,
    tpd: nullableInt,
    concurrency: nullableInt,
  }),
  /** Null when the coordinator could not be read (demo mode or unavailable). */
  observed: z
    .strictObject({
      dayRequests: z.number().int().min(0),
      dayTokens: z.number().int().min(0),
      latencyP50Ms: nullableInt,
      latencyP95Ms: nullableInt,
      failureRate: z.number().min(0).max(1).nullable(),
      available: z.boolean(),
    })
    .nullable(),
  estimated: z.strictObject({
    /** Usable requests a minute for this workshop's request size, after headroom and safety. */
    requestsPerMinute: z.number().min(0),
    /** Usable requests for the rest of the day, after today's observed use. */
    requestsToday: z.number().int().min(0),
    /** This model cannot take one request of this size at all. */
    tooLarge: z.boolean(),
  }),
});
export type ModelCapacity = z.infer<typeof ModelCapacitySchema>;

export const CapacityConstraintIdSchema = z.enum([
  'dialogue_per_minute',
  'evaluation_per_minute',
  'dialogue_today',
  'evaluation_today',
  'global_concurrency',
  'global_daily_requests',
  'workshop_daily_budget',
  'workshop_request_budget',
  'database_concurrent_sessions',
  'database_sessions_per_day',
  'session_request_rate',
  /** New sessions per minute through one participant link (how fast a workshop can fill). */
  'link_admissions_per_minute',
  /** Database statements a day through Hyperdrive on the Workers Free plan. */
  'database_daily_queries',
  'coordinator_daily_requests',
]);
export type CapacityConstraintId = z.infer<typeof CapacityConstraintIdSchema>;

export const CapacityConstraintSchema = z.strictObject({
  id: CapacityConstraintIdSchema,
  /** What the workshop needs. */
  demand: z.number().min(0),
  /** What is available (null: no limit configured). */
  limit: z.number().min(0).nullable(),
  source: FigureSourceSchema,
  /** Demand above the limit. */
  exceeded: z.boolean(),
});
export type CapacityConstraint = z.infer<typeof CapacityConstraintSchema>;

export const MeasurementSchema = z.strictObject({
  id: z.enum([
    'roleplay_input_tokens_groq',
    'roleplay_turn_rate_groq',
    'evaluation_request_tokens',
  ]),
  value: z.number(),
  unit: z.enum(['tokens', 'turns_per_minute']),
  measuredAt: z.string(),
});
export type Measurement = z.infer<typeof MeasurementSchema>;

export const CapacityWarningSchema = z.enum([
  'no_coordinator',
  'model_unavailable',
  'evaluation_too_large',
  'no_evaluation_model',
  'synchronized_start',
  'simultaneous_completion',
  'single_provider',
  'database_limit',
  /** More participants than one link admits per minute: filling the workshop takes minutes. */
  'slow_admission',
  'budget_too_small',
  'daily_allowance_low',
  'demo_mode',
]);
export type CapacityWarning = z.infer<typeof CapacityWarningSchema>;

export const CapacityEstimateSchema = z.strictObject({
  generatedAt: z.iso.datetime(),
  demand: z.strictObject({
    averageRequestsPerMinute: z.number().min(0),
    peakRequestsPerMinute: z.number().min(0),
    evaluationPeakPerMinute: z.number().min(0),
    dialogueRequests: z.number().int().min(0),
    evaluationRequests: z.number().int().min(0),
    /** Including an allowance for retries and failover. */
    totalRequests: z.number().int().min(0),
    inputTokens: z.number().int().min(0),
    outputTokens: z.number().int().min(0),
    perTurn: z.strictObject({ inputTokens: z.number().int(), outputTokens: z.number().int() }),
    perEvaluation: z.strictObject({
      inputTokens: z.number().int(),
      outputTokens: z.number().int(),
    }),
  }),
  supply: z.strictObject({
    dialoguePerMinute: z.number().min(0),
    evaluationPerMinute: z.number().min(0),
    dialogueToday: z.number().int().min(0),
    evaluationToday: z.number().int().min(0),
    /** Share of the configured ceilings counted as usable (never 1). */
    safetyFactor: z.number().min(0).max(1),
  }),
  models: z.array(ModelCapacitySchema),
  constraints: z.array(CapacityConstraintSchema),
  capacity: z.strictObject({
    /** Conservative number of participants in conversation at the same time. */
    simultaneousParticipants: z.number().int().min(0),
    /** Conservative number of complete participations (conversation and feedback) today. */
    participantsToday: z.number().int().min(0),
    binding: CapacityConstraintIdSchema.nullable(),
  }),
  verdict: z.enum(['fits', 'tight', 'exceeds']),
  warnings: z.array(CapacityWarningSchema),
  measurements: z.array(MeasurementSchema),
});
export type CapacityEstimate = z.infer<typeof CapacityEstimateSchema>;

// ---------------------------------------------------------------------------------------------
// Facilitator dashboard
// ---------------------------------------------------------------------------------------------

export const ProviderHealthSchema = z.strictObject({
  modelKey: z.string(),
  provider: z.string(),
  label: z.string(),
  health: z.enum(['ok', 'degraded', 'cooling_down', 'circuit_open']),
  latencyP50Ms: nullableInt,
  latencyP95Ms: nullableInt,
  failureRate: z.number().min(0).max(1).nullable(),
  inFlight: z.number().int().min(0),
  minuteRequestsRemaining: nullableInt,
  dayRequestsRemaining: nullableInt,
});
export type ProviderHealth = z.infer<typeof ProviderHealthSchema>;

export const WorkshopDashboardSchema = z.strictObject({
  generatedAt: z.iso.datetime(),
  workshop: WorkshopSchema,
  admission: z.strictObject({
    state: z.enum(['not_started', 'open', 'paused', 'closed', 'expired', 'cancelled']),
    freeSlots: z.number().int().min(0),
    admittedLastMinute: z.number().int().min(0),
  }),
  participants: z.strictObject({
    waiting: z.number().int().min(0),
    active: z.number().int().min(0),
    completed: z.number().int().min(0),
    admitted: z.number().int().min(0),
  }),
  evaluations: z.strictObject({
    ready: z.number().int().min(0),
    pending: z.number().int().min(0),
    cancelled: z.number().int().min(0),
  }),
  /** Service-wide coordinator state (all workshops and rehearsals); null if unavailable. */
  service: z
    .strictObject({
      queue: z.strictObject({
        dialogue: z.number().int().min(0),
        evaluation: z.number().int().min(0),
        other: z.number().int().min(0),
      }),
      providers: z.array(ProviderHealthSchema),
      dayRequestsRemaining: nullableInt,
      killSwitch: z.boolean(),
    })
    .nullable(),
  budget: z.strictObject({
    /** AI requests charged to this workshop so far (null when the coordinator is unavailable). */
    used: z.number().int().min(0).nullable(),
    limit: z.number().int().min(0),
    /**
     * Requests that conversations in progress and pending feedback may still need. The budget
     * cannot be lowered below `used + committed`, so no conversation is cut short.
     */
    committed: z.number().int().min(0),
  }),
});
export type WorkshopDashboard = z.infer<typeof WorkshopDashboardSchema>;

export const EvaluationProcessResultSchema = z.strictObject({
  processed: z.number().int().min(0),
  failed: z.number().int().min(0),
  /** Still pending after this step; the facilitator's page continues while it is open. */
  pending: z.number().int().min(0),
  retryAfterMs: z.number().int().min(0),
});
export type EvaluationProcessResult = z.infer<typeof EvaluationProcessResultSchema>;

// ---------------------------------------------------------------------------------------------
// Participant waiting room
// ---------------------------------------------------------------------------------------------

/** While a participant waits to be admitted to a workshop. */
export const AdmissionStatusSchema = z.strictObject({
  status: z.enum(['waiting', 'paused', 'not_started', 'closed', 'full']),
  /** Place in the queue, 1 = next (kept while admissions are paused). Null when closed or full. */
  position: z.number().int().min(1).nullable(),
  retryAfterMs: z.number().int().min(0),
});
export type AdmissionStatus = z.infer<typeof AdmissionStatusSchema>;
