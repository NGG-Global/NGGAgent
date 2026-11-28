import {
  DEFAULT_BRANDING,
  EngineStateSchema,
  PublicSimulationSchema,
  accessibleAccent,
  upgradeDefinition,
  readEvaluationReport,
} from '@ngg/shared';
import type {
  CompletionReason,
  EngineState,
  EvaluationResponse,
  GenerationInfo,
  LinkPreview,
  LinkStatus,
  ParticipantBranding,
  PublicSimulation,
  SessionCompletion,
  SessionMessage,
  SessionOutcome,
  SimulationDefinition,
} from '@ngg/shared';
import type { Database, ParticipantRequest, SqlClient } from '../db/database';
import { AppError } from '../http/errors';
import { selectExcerpts } from '../knowledge/retrieval';
import type { KnowledgeAudience, RetrievedExcerpt } from '../knowledge/retrieval';
import { sha256Hex } from '../studio/publishing';
import { fromBytea, hashAccessCode, normalizeAccessCode } from './access-code';

/** The participant's session credential (from the HttpOnly cookie): id and token. */
export interface SessionCredential {
  sessionId: string;
  token: string;
}

export interface SessionContext {
  request: ParticipantRequest;
  definition: SimulationDefinition;
  simulation: PublicSimulation;
  linkId: string;
  workshopId: string | null;
  transcript: SessionMessage[];
  state: EngineState | null;
  startedAt: Date;
  expiresAt: Date;
  completion: SessionCompletion | null;
  restartCount: number;
  /** Restarts left under the link's allowance (or the platform's default). */
  restartsLeft: number;
  report: EvaluationResponse | null;
  /** The workshop's cumulative request budget, charged by every AI request of the session. */
  workshopBudget: { key: string; limit: number } | null;
  /** The organisation's identity for the participant, or NGG's. */
  branding: ParticipantBranding;
  /** The participant deleted the conversation and its feedback. */
  removed: boolean;
}

/** The outcome of entering through a link (a workshop link may keep the participant waiting). */
export type AdmissionResult =
  /** `workshop`: admitted from a workshop's waiting room (the ticket cookie matters). */
  | { status: 'admitted'; sessionId: string; expiresAt: Date; workshop: boolean }
  | { status: 'waiting' | 'paused' | 'not_started'; position: number }
  | { status: 'closed' | 'full' };

/** The key under which the coordinator counts a workshop's cumulative request budget. */
export const workshopBudgetKey = (workshopId: string) => `workshop-total:${workshopId}`;

export interface StoredExchange {
  learner: SessionMessage;
  reply: SessionMessage;
  generation: GenerationInfo | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface BrandingRow extends Record<string, unknown> {
  display_name: string | null;
  primary_color: string | null;
  welcome_message: string | null;
  completion_message: string | null;
  has_logo: boolean | null;
  logo_updated_at: string | Date | null;
  retention_days: number | null;
}

/** What participants see of an organisation's branding (NGG's identity when a field is empty). */
function toBranding(row: BrandingRow, logoPath: string): ParticipantBranding {
  const version = row.logo_updated_at ? new Date(row.logo_updated_at).getTime() : 0;
  return {
    displayName: row.display_name,
    primaryColor: row.primary_color,
    accentColor: row.primary_color ? accessibleAccent(row.primary_color) : null,
    welcomeMessage: row.welcome_message,
    completionMessage: row.completion_message,
    logoUrl: row.has_logo ? `${logoPath}?v=${version}` : null,
  };
}

/** Maps start and restart outcomes from the database to API errors. */
function startError(status: string): AppError {
  switch (status) {
    case 'not_found':
      return new AppError('not_found', 'This link is not valid');
    case 'rate_limited':
      return new AppError('rate_limited', 'Too many attempts; try again shortly');
    case 'code_required':
      return new AppError('access_code_required', 'An access code is required');
    case 'code_invalid':
      return new AppError('access_code_invalid', 'The access code is not correct');
    case 'code_locked':
      return new AppError('access_code_locked', 'Too many wrong access codes');
    case 'sign_in_required':
      return new AppError('sign_in_required', 'Sign-in is required for this link');
    case 'not_member':
      return new AppError('not_member', 'The account is not a member of the organisation');
    case 'link_full':
      return new AppError('link_full', 'The link has reached its limit of conversations');
    case 'capacity':
    case 'quota':
      return new AppError('capacity_exceeded', 'No session can start right now');
    default:
      return new AppError('conflict', `The session cannot start (${status})`);
  }
}

/**
 * Participant sessions in the database. Every call runs as the participant (the session's
 * token, checked by begin_participant_request); the projections, scoped knowledge search and
 * writes go through the migration 8 functions. Nothing here returns hidden fields to routes
 * except the character definition, which only the engine receives.
 */
export class ParticipantRepository {
  constructor(private readonly db: Database) {}

  private async as<T>(
    credential: SessionCredential,
    fn: (sql: SqlClient, request: ParticipantRequest) => Promise<T>,
  ): Promise<T> {
    if (!UUID.test(credential.sessionId))
      throw new AppError('unauthenticated', 'No participant session');
    return this.db.asParticipant(credential.sessionId, await sha256Hex(credential.token), fn);
  }

  async preview(
    linkToken: string,
    credential: SessionCredential | null,
    signedIn: boolean,
  ): Promise<LinkPreview> {
    const hash = await sha256Hex(linkToken);
    // Everything a public client may know about the link, in one anonymous transaction.
    const { row, workshop, access, brand } = await this.db.anonymous(async (sql) => {
      const [found] = await sql.query<{
        status: LinkStatus;
        link_id: string | null;
        learner_brief: unknown;
        time_limit_minutes: number | null;
      }>(`select * from ngg_simulation.link_preview(decode($1, 'hex'))`, [hash]);
      const [state] = await sql.query<{ state: string | null }>(
        `select ngg_simulation.workshop_link_state(decode($1, 'hex')) as state`,
        [hash],
      );
      const [requirements] = await sql.query<{ requires_code: boolean; require_sign_in: boolean }>(
        `select requires_code, require_sign_in from ngg_simulation.link_access(decode($1, 'hex'))`,
        [hash],
      );
      const [branding] = await sql.query<BrandingRow>(
        `select * from ngg_simulation.link_branding(decode($1, 'hex'))`,
        [hash],
      );
      return { row: found, workshop: state?.state ?? null, access: requirements, brand: branding };
    });
    const status = row?.status ?? 'not_found';
    const workshopState: LinkPreview['workshop'] =
      workshop === null
        ? null
        : {
            state:
              workshop === 'open' || workshop === 'paused' || workshop === 'not_started'
                ? workshop
                : 'closed',
          };
    let existingSession: LinkPreview['existingSession'] = null;
    if (credential && row?.link_id) {
      existingSession = await this.as(credential, async (sql, request) => {
        const [session] = await sql.query<{ link_id: string }>(
          `select link_id from ngg_simulation.simulation_sessions where id = $1`,
          [request.sessionId],
        );
        return session?.link_id === row.link_id ? { status: request.status } : null;
      }).catch(() => null);
    }
    const branding = brand ? toBranding(brand, `/api/links/${linkToken}/logo`) : DEFAULT_BRANDING;
    const closed = {
      status,
      simulation: null,
      timeLimitMinutes: null,
      existingSession,
      workshop: workshopState,
      access: null,
      branding,
      privacy: null,
    } satisfies LinkPreview;
    if (status !== 'ok') return closed;
    const simulation = PublicSimulationSchema.safeParse(row?.learner_brief);
    if (!simulation.success) return { ...closed, status: 'unavailable' };
    return {
      status,
      simulation: simulation.data,
      timeLimitMinutes: row?.time_limit_minutes ?? null,
      existingSession,
      workshop: workshopState,
      access: {
        requiresCode: access?.requires_code === true,
        requiresSignIn: access?.require_sign_in === true,
        signedIn: access?.require_sign_in === true && signedIn,
      },
      branding,
      // Creators and organisation administrators can open every session's conversation and
      // feedback (results and review, Phase 8); participants are told before they start.
      privacy: {
        facilitatorsSeeConversation: true,
        facilitatorsSeeFeedback: true,
        retentionDays: Number(brand?.retention_days ?? 180),
      },
    };
  }

  /** The organisation's logo for the participant's own session (no logo: null). */
  async sessionLogo(
    credential: SessionCredential,
  ): Promise<{ bytes: Uint8Array; mime: string } | null> {
    const [row] = await this.as(credential, (sql) =>
      sql.query<{ logo: unknown; logo_mime: string }>(
        'select logo, logo_mime from ngg_simulation.participant_logo()',
      ),
    );
    const bytes = fromBytea(row?.logo);
    return bytes && row ? { bytes, mime: row.logo_mime } : null;
  }

  /** The organisation's logo for a link (no logo: null). */
  async logo(linkToken: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
    const hash = await sha256Hex(linkToken);
    const [row] = await this.db.anonymous((sql) =>
      sql.query<{ logo: unknown; logo_mime: string }>(
        `select logo, logo_mime from ngg_simulation.link_logo(decode($1, 'hex'))`,
        [hash],
      ),
    );
    const bytes = fromBytea(row?.logo);
    return bytes && row ? { bytes, mime: row.logo_mime } : null;
  }

  /**
   * Enters through a link: the access code and sign-in are checked, then a session starts, or,
   * for a workshop link, the database admits in order of arrival or keeps the participant's
   * place (the ticket is an HttpOnly cookie; only its hash is stored).
   */
  async enter(input: {
    linkToken: string;
    ticketHash: string;
    sessionHash: string;
    alias: string | undefined;
    accessCode: string | undefined;
    userId: string | null;
  }): Promise<AdmissionResult> {
    const linkHash = await sha256Hex(input.linkToken);
    const row = await this.db.anonymous(async (sql) => {
      const [access] = await sql.query<{ code_salt: unknown }>(
        `select code_salt from ngg_simulation.link_access(decode($1, 'hex'))`,
        [linkHash],
      );
      const salt = fromBytea(access?.code_salt);
      const code = input.accessCode ? normalizeAccessCode(input.accessCode) : '';
      const codeHash = salt && code ? await hashAccessCode(salt, code) : null;
      const [found] = await sql.query<{
        status: string;
        queue_position: number | null;
        session_id: string | null;
        expires_at: string | null;
      }>(
        `select * from ngg_simulation.enter_link(decode($1, 'hex'), decode($2, 'hex'), decode($3, 'hex'), $4,
           decode($5, 'hex'), $6)`,
        [
          linkHash,
          input.ticketHash,
          input.sessionHash,
          input.alias ?? null,
          codeHash,
          input.userId,
        ],
      );
      return found;
    });
    switch (row?.status) {
      case 'started':
      case 'admitted':
        if (!row.session_id || !row.expires_at) throw startError('unavailable');
        return {
          status: 'admitted',
          sessionId: row.session_id,
          expiresAt: new Date(row.expires_at),
          workshop: row.status === 'admitted',
        };
      case 'waiting':
      case 'paused':
      case 'not_started':
        return { status: row.status, position: Number(row.queue_position ?? 1) };
      case 'closed':
      case 'full':
        return { status: row.status };
      default:
        throw startError(row?.status ?? 'not_found');
    }
  }

  /** The participant deletes their conversation and feedback; the session row stays empty. */
  async deleteSession(credential: SessionCredential): Promise<void> {
    await this.as(credential, (sql) =>
      sql.query('select ngg_simulation.participant_delete_session()'),
    );
  }

  /** A waiting participant leaves the workshop queue. */
  async leaveQueue(ticketHash: string): Promise<void> {
    await this.db.anonymous((sql) =>
      sql.query(`select ngg_simulation.workshop_ticket_leave(decode($1, 'hex'))`, [ticketHash]),
    );
  }

  /**
   * Whether this participant's feedback may be prepared now (the workshop's evaluation timing
   * and the facilitator's switches). Records when feedback was first requested.
   */
  async evaluationGate(credential: SessionCredential): Promise<{
    allowed: boolean;
    reason: 'immediate' | 'after_dialogue' | 'facilitator' | 'paused' | 'cancelled';
  }> {
    return this.as(credential, async (sql) => {
      const [row] = await sql.query<{ allowed: boolean; reason: string }>(
        'select * from ngg_simulation.participant_evaluation_gate()',
      );
      const reason = row?.reason;
      return {
        allowed: row?.allowed === true,
        reason:
          reason === 'after_dialogue' ||
          reason === 'facilitator' ||
          reason === 'paused' ||
          reason === 'cancelled'
            ? reason
            : 'immediate',
      };
    });
  }

  /** Everything a turn or a view needs, read in one transaction. */
  async load(credential: SessionCredential): Promise<SessionContext> {
    return this.as(credential, (sql, request) => this.read(sql, request));
  }

  private async read(sql: SqlClient, request: ParticipantRequest): Promise<SessionContext> {
    const [projection] = await sql.query<{
      d: { link_id?: string; learner_brief?: unknown; character?: unknown } | null;
    }>('select ngg_simulation.participant_character_definition() as d');
    const data = projection?.d;
    const definition = upgradeDefinition(data?.character);
    const simulation = PublicSimulationSchema.safeParse(data?.learner_brief);
    if (!data || !definition.ok || !simulation.success) {
      console.error(
        JSON.stringify({ event: 'published_version_invalid', versionId: request.versionId }),
      );
      throw new AppError('internal_error', 'The simulation could not be loaded');
    }
    const [session] = await sql.query<{
      started_at: string;
      expires_at: string;
      workshop_id: string | null;
      max_turns: number | null;
      engine_state: unknown;
      completion_reason: CompletionReason | null;
      outcome: SessionOutcome | null;
      restart_count: number;
    }>(
      `select started_at, expires_at, workshop_id, max_turns, engine_state, completion_reason, outcome,
              restart_count
         from ngg_simulation.simulation_sessions where id = $1`,
      [request.sessionId],
    );
    if (!session) throw new AppError('unauthenticated', 'No participant session');
    const messages = await sql.query<{
      turn_number: number;
      speaker: 'learner' | 'character';
      content: string;
    }>(
      `select turn_number, speaker, content from ngg_simulation.conversation_messages
        where session_id = $1 order by turn_number`,
      [request.sessionId],
    );
    const [result] = await sql.query<{ report: unknown }>(
      `select report from ngg_simulation.evaluation_results where session_id = $1`,
      [request.sessionId],
    );
    const [brand] = await sql.query<BrandingRow & { restarts_left: number; removed: boolean }>(
      'select * from ngg_simulation.participant_branding()',
    );
    const state = EngineStateSchema.safeParse(session.engine_state);
    const transcript = messages.map((m) => ({
      n: Number(m.turn_number),
      role: m.speaker,
      content: m.content,
    }));
    const report = readEvaluationReport(result?.report, {
      criteria: simulation.data.criteria.map((criterion) => ({ ...criterion, weight: 1 })),
      transcript,
    });
    const completion = completionOf(request.status, session);
    const [workshop] = await sql.query<{
      workshop_id: string;
      request_budget: number | null;
      max_turns: number | null;
    }>('select * from ngg_simulation.participant_workshop_budget()');
    // A workshop session keeps the turn limit it was admitted with (never shortened later).
    const sessionTurns = session.max_turns ?? workshop?.max_turns ?? null;
    const versionTurns = definition.definition.advanced.maxTurns;
    const maxTurns =
      sessionTurns === null ? versionTurns : Math.min(sessionTurns, versionTurns ?? sessionTurns);
    return {
      request,
      definition: {
        ...definition.definition,
        advanced: { ...definition.definition.advanced, maxTurns },
      },
      simulation: { ...simulation.data, maxTurns: maxTurns ?? simulation.data.maxTurns },
      linkId: data.link_id ?? '',
      workshopId: session.workshop_id,
      transcript,
      state: state.success ? state.data : null,
      startedAt: new Date(session.started_at),
      expiresAt: new Date(session.expires_at),
      completion,
      restartCount: Number(session.restart_count),
      restartsLeft: Number(brand?.restarts_left ?? 0),
      report,
      branding: brand ? toBranding(brand, '/api/session/logo') : DEFAULT_BRANDING,
      removed: brand?.removed === true,
      workshopBudget:
        workshop && workshop.request_budget !== null
          ? { key: workshopBudgetKey(workshop.workshop_id), limit: Number(workshop.request_budget) }
          : null,
    };
  }

  /** The session, and the exchange already stored under this request key (one transaction). */
  async loadForTurn(
    credential: SessionCredential,
    requestKey: string,
  ): Promise<{ context: SessionContext; existing: StoredExchange | null }> {
    return this.as(credential, async (sql, request) => ({
      context: await this.read(sql, request),
      existing: await this.exchangeByKey(sql, request.sessionId, requestKey),
    }));
  }

  /** The exchange stored earlier under this request key, if any. */
  async storedExchange(
    credential: SessionCredential,
    requestKey: string,
  ): Promise<StoredExchange | null> {
    return this.as(credential, (sql, request) =>
      this.exchangeByKey(sql, request.sessionId, requestKey),
    );
  }

  private async exchangeByKey(
    sql: SqlClient,
    sessionId: string,
    requestKey: string,
  ): Promise<StoredExchange | null> {
    const rows = await sql.query<{
      turn_number: number;
      speaker: 'learner' | 'character';
      content: string;
      generation: GenerationInfo | null;
    }>(
      `select m.turn_number, m.speaker, m.content, m.generation
         from ngg_simulation.conversation_messages m
         join ngg_simulation.conversation_messages k
           on k.session_id = m.session_id and m.turn_number in (k.turn_number, k.turn_number + 1)
        where k.session_id = $1 and k.request_key = $2
        order by m.turn_number`,
      [sessionId, requestKey],
    );
    const [learner, reply] = rows;
    if (!learner || !reply) return null;
    return {
      learner: { n: Number(learner.turn_number), role: 'learner', content: learner.content },
      reply: { n: Number(reply.turn_number), role: 'character', content: reply.content },
      generation: reply.generation,
    };
  }

  /** Passages for one audience, from the session's published knowledge assignments only. */
  async searchKnowledge(
    credential: SessionCredential,
    audience: KnowledgeAudience,
    query: string,
  ): Promise<RetrievedExcerpt[]> {
    const text = query.trim().slice(0, 4000);
    if (text === '') return [];
    const rows = await this.as(credential, (sql) =>
      sql.query<{
        source_id: string;
        source_title: string;
        version_id: string;
        version_no: number;
        ordinal: number;
        heading: string | null;
        content: string;
        rank: number;
      }>(`select * from ngg_simulation.participant_search_knowledge($1, $2, 12)`, [audience, text]),
    );
    return selectExcerpts(
      rows.map((row) => ({
        knowledgeBaseName: '',
        documentTitle: row.source_title,
        sourceId: row.source_id,
        versionId: row.version_id,
        versionNo: Number(row.version_no),
        ordinal: Number(row.ordinal),
        heading: row.heading,
        text: row.content,
        rank: Number(row.rank),
      })),
      audience,
    );
  }

  async recordTurn(
    credential: SessionCredential,
    input: {
      requestKey: string;
      learner: string;
      reply: string;
      generation: GenerationInfo;
      state: EngineState;
      completion: SessionCompletion | null;
    },
  ): Promise<{
    exchange: StoredExchange;
    replayed: boolean;
    learnerTurns: number;
    allowed: number;
  }> {
    return this.as(credential, async (sql, request) => {
      const [row] = await sql.query<{
        learner_turns_used: number;
        learner_turns_allowed: number;
        replayed: boolean;
      }>(`select * from ngg_simulation.record_turn($1, $2, $3, $4, $5, $6, $7)`, [
        input.requestKey,
        input.learner,
        input.reply,
        JSON.stringify(input.generation),
        JSON.stringify(input.state),
        input.completion?.reason ?? null,
        input.completion?.outcome ?? null,
      ]);
      const exchange = await this.exchangeByKey(sql, request.sessionId, input.requestKey);
      if (!row || !exchange)
        throw new AppError('internal_error', 'The exchange could not be stored');
      return {
        exchange,
        replayed: row.replayed,
        learnerTurns: Number(row.learner_turns_used),
        allowed: Number(row.learner_turns_allowed),
      };
    });
  }

  async finish(credential: SessionCredential, reason: 'participant' | 'time_limit'): Promise<void> {
    await this.as(credential, (sql) =>
      sql.query(`select ngg_simulation.finish_session($1)`, [reason]),
    );
  }

  async restart(
    credential: SessionCredential,
    newHash: string,
  ): Promise<{ sessionId: string; expiresAt: Date }> {
    const row = await this.as(credential, async (sql) => {
      const [found] = await sql.query<{
        status: string;
        session_id: string | null;
        expires_at: string | null;
      }>(`select * from ngg_simulation.restart_link_session(decode($1, 'hex'))`, [newHash]);
      return found;
    });
    if (!row || row.status !== 'ok' || !row.session_id || !row.expires_at) {
      throw startError(row?.status ?? 'unavailable');
    }
    return { sessionId: row.session_id, expiresAt: new Date(row.expires_at) };
  }

  /** The evaluator's projection and the stored transcript (never the character's projection). */
  async evaluatorContext(credential: SessionCredential): Promise<{
    request: ParticipantRequest;
    definition: SimulationDefinition;
    transcript: SessionMessage[];
    completion: SessionCompletion | null;
    report: EvaluationResponse | null;
    workshopBudget: { key: string; limit: number } | null;
  }> {
    return this.as(credential, async (sql, request) => {
      const [projection] = await sql.query<{ d: { evaluator?: unknown } | null }>(
        'select ngg_simulation.participant_evaluator_definition() as d',
      );
      const definition = upgradeDefinition(projection?.d?.evaluator);
      if (!definition.ok)
        throw new AppError('internal_error', 'The simulation could not be loaded');
      const messages = await sql.query<{
        turn_number: number;
        speaker: 'learner' | 'character';
        content: string;
      }>(
        `select turn_number, speaker, content from ngg_simulation.conversation_messages
          where session_id = $1 order by turn_number`,
        [request.sessionId],
      );
      const [result] = await sql.query<{ report: unknown }>(
        `select report from ngg_simulation.evaluation_results where session_id = $1`,
        [request.sessionId],
      );
      const transcript = messages.map((m) => ({
        n: Number(m.turn_number),
        role: m.speaker,
        content: m.content,
      }));
      const [session] = await sql.query<{
        status: string;
        completion_reason: CompletionReason | null;
        outcome: SessionOutcome | null;
      }>(
        `select status, completion_reason, outcome from ngg_simulation.simulation_sessions where id = $1`,
        [request.sessionId],
      );
      const [workshop] = await sql.query<{ workshop_id: string; request_budget: number | null }>(
        'select workshop_id, request_budget from ngg_simulation.participant_workshop_budget()',
      );
      return {
        request,
        definition: definition.definition,
        transcript,
        workshopBudget:
          workshop && workshop.request_budget !== null
            ? {
                key: workshopBudgetKey(workshop.workshop_id),
                limit: Number(workshop.request_budget),
              }
            : null,
        completion: completionOf(request.status, session),
        report: readEvaluationReport(result?.report, {
          criteria: definition.definition.evaluation.criteria,
          transcript,
        }),
      };
    });
  }

  async recordReport(credential: SessionCredential, report: EvaluationResponse): Promise<void> {
    await this.as(credential, (sql) =>
      sql.query(`select ngg_simulation.record_session_report($1, $2, $3, $4, $5)`, [
        JSON.stringify(report),
        report.overall.score,
        report.overall.passed,
        JSON.stringify(analyticsCriteria(report)),
        JSON.stringify(report.generation),
      ]),
    );
  }
}

/** How the conversation ended, from the session row. */
function completionOf(
  status: string,
  session:
    { completion_reason: CompletionReason | null; outcome: SessionOutcome | null } | undefined,
): SessionCompletion | null {
  if (status === 'expired') return { reason: 'expired', outcome: null };
  if (session?.completion_reason) {
    return { reason: session.completion_reason, outcome: session.outcome };
  }
  return status === 'ended' ? { reason: 'participant', outcome: null } : null;
}

/**
 * The per-criterion summary stored next to the report for analytics: status and score on the
 * scale. Never quotations (they live only in the report, and are redacted with the transcript).
 */
export function analyticsCriteria(report: EvaluationResponse) {
  return report.criteria.map((criterion) => ({
    criterionId: criterion.criterionId,
    status: criterion.status,
    score: criterion.score,
  }));
}
