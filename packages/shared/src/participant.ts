import { ParticipantBrandingSchema } from './branding';
import { z } from 'zod';
import { GenerationInfoSchema } from './api';
import { LIMITS } from './limits';
import {
  CharacterStateSchema,
  ConversationRoleSchema,
  EvaluationResponseSchema,
  LearnerMessageSchema,
  SessionCompletionSchema,
} from './session';
import { PublicSimulationSchema } from './simulation';

/**
 * Published versions, participant links and participant sessions (Phase 7).
 *
 * A participant reaches a simulation through a link. The session token lives in an HttpOnly
 * cookie set by the API; the browser never sees it. Everything here is learner-safe: no hidden
 * persona fields, no state variables, no rubric details beyond criterion labels.
 */

// ---------------------------------------------------------------------------------------------
// Creator side: publishing and links
// ---------------------------------------------------------------------------------------------

export const PublishedVersionSchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().min(1),
  status: z.enum(['published', 'retired']),
  title: z.string(),
  publishedAt: z.iso.datetime(),
  sessions: z.number().int().min(0),
});
export type PublishedVersion = z.infer<typeof PublishedVersionSchema>;

export const LINK_LIMITS = {
  labelMax: 120,
  maxSessions: 500,
  maxDays: 90,
  maxConcurrent: 500,
  maxRestarts: 10,
  /** Access codes are generated: 8 characters without look-alikes (about 40 bits). */
  accessCodeLength: 8,
} as const;

export const ParticipantLinkSchema = z.strictObject({
  id: z.uuid(),
  versionId: z.uuid(),
  version: z.number().int().min(1),
  label: z.string(),
  expiresAt: z.iso.datetime(),
  maxSessions: z.number().int().min(1),
  sessionsStarted: z.number().int().min(0),
  /** `unavailable`: its version is no longer published (the simulation was unpublished). */
  status: z.enum(['active', 'revoked', 'expired', 'exhausted', 'unavailable']),
  /** Participants enter a separate access code as well as opening the link. */
  requiresCode: z.boolean(),
  /** Participants sign in and must be members of the organisation. */
  requireSignIn: z.boolean(),
  /** The most conversations in progress through this link (null: no link-specific limit). */
  maxConcurrent: z.number().int().min(1).nullable(),
  /** Restarts allowed per participant (null: the platform's default). */
  maxRestarts: z.number().int().min(0).nullable(),
  createdAt: z.iso.datetime(),
});
export type ParticipantLink = z.infer<typeof ParticipantLinkSchema>;

export const PublishingStateSchema = z.strictObject({
  versions: z.array(PublishedVersionSchema),
  links: z.array(ParticipantLinkSchema),
  /** Whether the current draft differs from the latest published version. */
  draftChanged: z.boolean(),
});
export type PublishingState = z.infer<typeof PublishingStateSchema>;

export const PublishRequestSchema = z.strictObject({
  /** The draft revision the creator reviewed; publishing a newer, unseen draft is refused. */
  revision: z.number().int().min(1),
});
export type PublishRequest = z.infer<typeof PublishRequestSchema>;

export const CreateLinkRequestSchema = z.strictObject({
  versionId: z.uuid(),
  label: z.string().trim().max(LINK_LIMITS.labelMax),
  expiresInDays: z.number().int().min(1).max(LINK_LIMITS.maxDays),
  maxSessions: z.number().int().min(1).max(LINK_LIMITS.maxSessions),
  /** Generate an access code, shown once with the link. */
  accessCode: z.boolean().default(false),
  requireSignIn: z.boolean().default(false),
  maxConcurrent: z.number().int().min(1).max(LINK_LIMITS.maxConcurrent).nullable().default(null),
  maxRestarts: z.number().int().min(0).max(LINK_LIMITS.maxRestarts).nullable().default(null),
});
export type CreateLinkRequest = z.input<typeof CreateLinkRequestSchema>;

/** Returned once, when the link is created: the token is never stored in readable form. */
export const CreatedLinkSchema = z.strictObject({
  link: ParticipantLinkSchema,
  url: z.string(),
  /** The access code, when the link has one. Shown once: only a salted hash is stored. */
  accessCode: z.string().nullable(),
});
export type CreatedLink = z.infer<typeof CreatedLinkSchema>;

// ---------------------------------------------------------------------------------------------
// Participant side
// ---------------------------------------------------------------------------------------------

/** Link tokens are 43 URL-safe base64 characters (32 random bytes). */
export const LinkTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const LinkStatusSchema = z.enum([
  'ok',
  'not_found',
  'revoked',
  'expired',
  'exhausted',
  'unavailable',
  'workshop_closed',
]);
export type LinkStatus = z.infer<typeof LinkStatusSchema>;

export const LinkPreviewSchema = z.strictObject({
  status: LinkStatusSchema,
  simulation: PublicSimulationSchema.nullable(),
  /** Time limit of the conversation in minutes, if the designer set one. */
  timeLimitMinutes: z.number().int().nullable(),
  /** This browser already has a session from this link that can be resumed or reviewed. */
  existingSession: z.strictObject({ status: z.enum(['active', 'ended', 'expired']) }).nullable(),
  /** A workshop link: participants are admitted in order, within the workshop's limits. */
  workshop: z
    .strictObject({ state: z.enum(['not_started', 'open', 'paused', 'closed']) })
    .nullable(),
  /** What the participant needs besides the link (null when the link cannot be used). */
  access: z
    .strictObject({
      requiresCode: z.boolean(),
      requiresSignIn: z.boolean(),
      /** This browser is signed in (only reported when the link requires sign-in). */
      signedIn: z.boolean(),
    })
    .nullable(),
  /** The organisation's identity, or NGG's when it has none. */
  branding: ParticipantBrandingSchema,
  /** Who can see what, and for how long (shown before the participant starts). */
  privacy: z
    .strictObject({
      facilitatorsSeeConversation: z.boolean(),
      facilitatorsSeeFeedback: z.boolean(),
      retentionDays: z.number().int().min(1),
    })
    .nullable(),
});
export type LinkPreview = z.infer<typeof LinkPreviewSchema>;

export const StartSessionRequestSchema = z.strictObject({
  /** Optional name or nickname the participant chooses. Not required and not verified. */
  alias: z.string().trim().max(60).optional(),
  /** The link's access code, when it has one (case and spaces are ignored). */
  accessCode: z.string().trim().max(32).optional(),
});
export type StartSessionRequest = z.infer<typeof StartSessionRequestSchema>;

export const SessionMessageSchema = z.strictObject({
  /** Utterance number: 1 is the character's opening message. */
  n: z.number().int().min(1),
  role: ConversationRoleSchema,
  content: z.string().min(1).max(LIMITS.characterMessageMaxChars),
});
export type SessionMessage = z.infer<typeof SessionMessageSchema>;

export const EvaluationStatusSchema = z.enum(['none', 'pending', 'ready', 'failed']);

export const ParticipantSessionViewSchema = z.strictObject({
  status: z.enum(['active', 'ended', 'expired']),
  simulation: PublicSimulationSchema,
  transcript: z.array(SessionMessageSchema),
  learnerTurns: z.number().int().min(0),
  maxTurns: z.number().int().min(1),
  startedAt: z.iso.datetime(),
  /** When the conversation ends automatically (time limit or the session's maximum duration). */
  endsAt: z.iso.datetime(),
  timeLimitMinutes: z.number().int().nullable(),
  /** A visible cue of the character's mood, derived from the state; never the variables. */
  characterState: CharacterStateSchema,
  completion: SessionCompletionSchema.nullable(),
  evaluation: z.strictObject({
    status: EvaluationStatusSchema,
    report: EvaluationResponseSchema.nullable(),
  }),
  /** Whether "start again" is still possible for this session. */
  canRestart: z.boolean(),
  /** Replies come from the deterministic demo provider (demo mode); the screens label it. */
  simulated: z.boolean(),
  /** The organisation's identity (completion message, colour, logo), or NGG's. */
  branding: ParticipantBrandingSchema,
  /** The participant deleted this conversation and its feedback. */
  removed: z.boolean(),
});
export type ParticipantSessionView = z.infer<typeof ParticipantSessionViewSchema>;

export const ParticipantTurnRequestSchema = z.strictObject({
  message: LearnerMessageSchema,
});
export type ParticipantTurnRequest = z.infer<typeof ParticipantTurnRequestSchema>;

/** The result of one exchange, as JSON or as the final event of a stream. */
export const ParticipantTurnResultSchema = z.strictObject({
  learner: SessionMessageSchema,
  reply: SessionMessageSchema,
  learnerTurns: z.number().int().min(1),
  turnsRemaining: z.number().int().min(0),
  characterState: CharacterStateSchema,
  completion: SessionCompletionSchema.nullable(),
  generation: GenerationInfoSchema,
  /** True when this result was stored earlier under the same idempotency key. */
  replayed: z.boolean(),
});
export type ParticipantTurnResult = z.infer<typeof ParticipantTurnResultSchema>;

/**
 * Server-sent events of a streamed turn. `reset` means the text shown so far is discarded
 * (another model took over); `done` carries the stored result, which is authoritative.
 * While no capacity is free, `waiting` is sent instead of any character text.
 */
export const TurnStreamEventSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('waiting'), retryAfterMs: z.number().int().min(0).nullable() }),
  z.strictObject({ type: z.literal('delta'), text: z.string() }),
  z.strictObject({ type: z.literal('reset') }),
  z.strictObject({ type: z.literal('done'), result: ParticipantTurnResultSchema }),
  z.strictObject({
    type: z.literal('error'),
    code: z.string(),
    retryAfterMs: z.number().int().min(0).nullable(),
  }),
]);
export type TurnStreamEvent = z.infer<typeof TurnStreamEventSchema>;

export const EvaluationJobStatusSchema = z.strictObject({
  /** `deferred`: a workshop prepares feedback later (`reason` says when). */
  status: z.enum(['queued', 'running', 'deferred']),
  retryAfterMs: z.number().int().min(0),
  reason: z.enum(['after_dialogue', 'facilitator', 'paused', 'cancelled']).optional(),
});
export type EvaluationJobStatus = z.infer<typeof EvaluationJobStatusSchema>;
