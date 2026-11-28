import { upgradeDefinition } from '@ngg/shared';
import type {
  SimulationDefinition,
  Workshop,
  WorkshopConfig,
  WorkshopControl,
  WorkshopVersionOption,
} from '@ngg/shared';
import type { Database, SqlClient } from '../db/database';
import { AppError } from '../http/errors';
import { generateAccessCode, hashAccessCode, newSalt, toHex } from '../participant/access-code';
import { newToken } from '../studio/publishing';
import { requireAccess } from '../studio/repository';
import type { DatabaseLimits } from './capacity';
import { DIALOGUE_RETRY_ALLOWANCE, EVALUATION_RETRY_ALLOWANCE } from './capacity';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A participant counts as waiting while their page has asked within this window. */
const PRESENT_SECONDS = 90;

interface WorkshopRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  name: string;
  status: Workshop['status'];
  starts_at: string | Date;
  ends_at: string | Date;
  capacity: number;
  version_id: string;
  expected_participants: number;
  expected_duration_minutes: number;
  max_turns: number;
  admission_policy: Workshop['admissionPolicy'];
  admission_rate_per_minute: number;
  admission_paused: boolean;
  admit_quota: number;
  evaluation_timing: Workshop['evaluationTiming'];
  evaluations_paused: boolean;
  evaluations_released_at: string | Date | null;
  request_budget: number;
  opened_at: string | Date | null;
  closed_at: string | Date | null;
  created_at: string | Date;
  state: string;
  simulation_id: string;
  simulation_title: string;
  version: number;
  version_max_turns: number;
  link_id: string | null;
  link_revoked_at: string | Date | null;
  link_expires_at: string | Date | null;
  link_max_sessions: number | null;
  link_sessions_started: number | null;
  link_has_code: boolean | null;
  link_require_sign_in: boolean | null;
  version_status: 'published' | 'retired';
}

const iso = (value: string | Date) => new Date(value).toISOString();
const isoOrNull = (value: string | Date | null) => (value === null ? null : iso(value));

// Workshops configured before Phase 9 have no version and are not listed.
const WORKSHOP_SELECT = `
  select w.id, w.organization_id, w.name, w.status, w.starts_at, w.ends_at, w.capacity,
         w.version_id, w.expected_participants, w.expected_duration_minutes, w.max_turns,
         w.admission_policy, w.admission_rate_per_minute, w.admission_paused, w.admit_quota,
         w.evaluation_timing, w.evaluations_paused, w.evaluations_released_at, w.request_budget,
         w.opened_at, w.closed_at, w.created_at, ngg_simulation.workshop_state(w) as state,
         v.simulation_id, s.title as simulation_title, v.version, v.max_turns as version_max_turns,
         v.status as version_status,
         l.id as link_id, l.revoked_at as link_revoked_at, l.expires_at as link_expires_at,
         l.max_sessions as link_max_sessions, l.sessions_started as link_sessions_started,
         l.access_code_salt is not null as link_has_code, l.require_sign_in as link_require_sign_in
    from ngg_simulation.workshops w
    join ngg_simulation.simulation_versions v on v.id = w.version_id
    join ngg_simulation.simulations s on s.id = v.simulation_id
    left join lateral (
      select pl.id, pl.revoked_at, pl.expires_at, pl.max_sessions, pl.sessions_started,
             pl.access_code_salt, pl.require_sign_in
        from ngg_simulation.participant_links pl
       where pl.workshop_id = w.id
       order by pl.created_at desc
       limit 1
    ) l on true
   where w.version_id is not null`;

function linkStatus(row: WorkshopRow): NonNullable<Workshop['link']>['status'] {
  if (row.link_revoked_at) return 'revoked';
  // The simulation was unpublished: the link no longer admits anyone.
  if (row.version_status !== 'published') return 'unavailable';
  if (row.link_expires_at && new Date(row.link_expires_at).getTime() <= Date.now()) {
    return 'expired';
  }
  return Number(row.link_sessions_started) >= Number(row.link_max_sessions)
    ? 'exhausted'
    : 'active';
}

function toWorkshop(row: WorkshopRow): Workshop {
  return {
    id: row.id,
    organizationId: row.organization_id,
    status: row.status,
    name: row.name,
    versionId: row.version_id,
    expectedParticipants: Number(row.expected_participants),
    maxSimultaneous: Number(row.capacity),
    expectedDurationMinutes: Number(row.expected_duration_minutes),
    maxTurns: Number(row.max_turns),
    admissionPolicy: row.admission_policy,
    admissionRatePerMinute: Number(row.admission_rate_per_minute),
    evaluationTiming: row.evaluation_timing,
    startsAt: iso(row.starts_at),
    endsAt: iso(row.ends_at),
    requestBudget: Number(row.request_budget),
    simulationId: row.simulation_id,
    simulationTitle: row.simulation_title,
    version: Number(row.version),
    versionMaxTurns: Number(row.version_max_turns),
    admissionPaused: row.admission_paused,
    admitQuota: Number(row.admit_quota),
    evaluationsPaused: row.evaluations_paused,
    evaluationsReleasedAt: isoOrNull(row.evaluations_released_at),
    openedAt: isoOrNull(row.opened_at),
    closedAt: isoOrNull(row.closed_at),
    link: row.link_id
      ? {
          id: row.link_id,
          status: linkStatus(row),
          sessionsStarted: Number(row.link_sessions_started ?? 0),
          requiresCode: row.link_has_code === true,
          requireSignIn: row.link_require_sign_in === true,
        }
      : null,
    createdAt: iso(row.created_at),
  };
}

export interface WorkshopCounts {
  state: 'not_started' | 'open' | 'paused' | 'closed' | 'expired' | 'cancelled';
  waiting: number;
  active: number;
  completed: number;
  admitted: number;
  admittedLastMinute: number;
  evaluationsReady: number;
  evaluationsPending: number;
  evaluationsCancelled: number;
  /** Requests that conversations in progress and pending feedback may still need. */
  committedRequests: number;
}

/**
 * Workshops for facilitators (organisation administrators and creators). Every query runs as
 * the signed-in user under row level security; state changes go through the audited
 * workshop_control and cancel_workshop_evaluations functions, which check the role again.
 */
export class WorkshopRepository {
  constructor(private readonly db: Database) {}

  private as<T>(userId: string, fn: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.db.asUser(userId, async (sql, request) => {
      requireAccess(request);
      return fn(sql);
    });
  }

  private async read(sql: SqlClient, id: string): Promise<Workshop> {
    if (!UUID.test(id)) throw new AppError('not_found', 'Workshop not found');
    const [row] = await sql.query<WorkshopRow>(`${WORKSHOP_SELECT} and w.id = $1`, [id]);
    if (!row) throw new AppError('not_found', 'Workshop not found');
    return toWorkshop(row);
  }

  /** Published versions the user may run a workshop with. */
  async versions(userId: string): Promise<WorkshopVersionOption[]> {
    return this.as(userId, async (sql) => {
      const rows = await sql.query<{
        organization_id: string;
        simulation_id: string;
        simulation_title: string;
        id: string;
        version: number;
        max_turns: number;
        estimated_minutes: number;
        published_at: string | Date | null;
      }>(
        `select v.organization_id, v.simulation_id, s.title as simulation_title, v.id, v.version,
                v.max_turns, v.estimated_minutes, v.published_at
           from ngg_simulation.simulation_versions v
           join ngg_simulation.simulations s on s.id = v.simulation_id
          where v.status = 'published'
            and v.organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator']))
          order by s.title, v.version desc
          limit 200`,
      );
      return rows.map((row) => ({
        organizationId: row.organization_id,
        simulationId: row.simulation_id,
        simulationTitle: row.simulation_title,
        versionId: row.id,
        version: Number(row.version),
        maxTurns: Number(row.max_turns),
        estimatedMinutes: Number(row.estimated_minutes),
        publishedAt: isoOrNull(row.published_at),
      }));
    });
  }

  async list(userId: string): Promise<Workshop[]> {
    return this.as(userId, async (sql) =>
      (await sql.query<WorkshopRow>(`${WORKSHOP_SELECT} order by w.starts_at desc limit 100`)).map(
        toWorkshop,
      ),
    );
  }

  async get(userId: string, id: string): Promise<Workshop> {
    return this.as(userId, (sql) => this.read(sql, id));
  }

  /** The version must be published in the same organisation, and its turn limit respected. */
  private async checkVersion(sql: SqlClient, organizationId: string, config: WorkshopConfig) {
    const [version] = await sql.query<{ max_turns: number }>(
      `select v.max_turns from ngg_simulation.simulation_versions v
        where v.id = $1 and v.organization_id = $2 and v.status = 'published'`,
      [config.versionId, organizationId],
    );
    if (!version) {
      throw new AppError('validation_failed', 'The version is not a published version', [
        { path: 'config.versionId', message: 'not_published' },
      ]);
    }
    if (config.maxTurns > Number(version.max_turns)) {
      throw new AppError('validation_failed', 'More turns than the version allows', [
        { path: 'config.maxTurns', message: 'more_than_version' },
      ]);
    }
  }

  async create(userId: string, organizationId: string, config: WorkshopConfig): Promise<Workshop> {
    return this.as(userId, async (sql) => {
      const [allowed] = await sql.query<{ ok: boolean }>(
        `select ngg_simulation.has_org_role($1, array['org_admin', 'creator']) as ok`,
        [organizationId],
      );
      if (!allowed?.ok) throw new AppError('forbidden', 'Only creators can plan workshops');
      await this.checkVersion(sql, organizationId, config);
      const [row] = await sql.query<{ id: string }>(
        `insert into ngg_simulation.workshops
           (organization_id, name, starts_at, ends_at, capacity, status, version_id,
            expected_participants, expected_duration_minutes, max_turns, admission_policy,
            admission_rate_per_minute, evaluation_timing, request_budget)
         values ($1, $2, $3, $4, $5, 'planned', $6, $7, $8, $9, $10, $11, $12, $13)
         returning id`,
        [
          organizationId,
          config.name,
          config.startsAt,
          config.endsAt,
          config.maxSimultaneous,
          config.versionId,
          config.expectedParticipants,
          config.expectedDurationMinutes,
          config.maxTurns,
          config.admissionPolicy,
          config.admissionRatePerMinute,
          config.evaluationTiming,
          config.requestBudget,
        ],
      );
      if (!row) throw new AppError('internal_error', 'The workshop could not be created');
      return this.read(sql, row.id);
    });
  }

  /** The whole configuration can change only before the workshop opens. */
  async update(userId: string, id: string, config: WorkshopConfig): Promise<Workshop> {
    return this.as(userId, async (sql) => {
      const current = await this.read(sql, id);
      if (current.status !== 'planned') {
        throw new AppError('conflict', 'An open workshop is changed with its controls');
      }
      await this.checkVersion(sql, current.organizationId, config);
      const updated = await sql.query(
        `update ngg_simulation.workshops
            set name = $2, starts_at = $3, ends_at = $4, capacity = $5, version_id = $6,
                expected_participants = $7, expected_duration_minutes = $8, max_turns = $9,
                admission_policy = $10, admission_rate_per_minute = $11, evaluation_timing = $12,
                request_budget = $13
          where id = $1 and status = 'planned'
          returning id`,
        [
          id,
          config.name,
          config.startsAt,
          config.endsAt,
          config.maxSimultaneous,
          config.versionId,
          config.expectedParticipants,
          config.expectedDurationMinutes,
          config.maxTurns,
          config.admissionPolicy,
          config.admissionRatePerMinute,
          config.evaluationTiming,
          config.requestBudget,
        ],
      );
      if (updated.length === 0) throw new AppError('not_found', 'Workshop not found');
      return this.read(sql, id);
    });
  }

  /**
   * A facilitator control. `cancel_evaluations` returns how many sessions it affected; the
   * budget can be lowered only down to what is already used or committed (`minimumBudget`).
   */
  async control(
    userId: string,
    id: string,
    control: WorkshopControl,
    minimumBudget?: number,
  ): Promise<{ workshop: Workshop; affected: number | null }> {
    return this.as(userId, async (sql) => {
      if (!UUID.test(id)) throw new AppError('not_found', 'Workshop not found');
      let affected: number | null = null;
      if (control.action === 'cancel_evaluations') {
        const [row] = await sql.query<{ affected: number }>(
          `select ngg_simulation.cancel_workshop_evaluations($1, $2::uuid[]) as affected`,
          [id, control.sessionIds ?? null],
        );
        affected = Number(row?.affected ?? 0);
      } else {
        if (
          control.action === 'set_budget' &&
          minimumBudget !== undefined &&
          control.value < minimumBudget
        ) {
          throw new AppError(
            'validation_failed',
            'The budget cannot be lower than what is used or committed',
            [{ path: 'value', message: 'below_committed' }],
          );
        }
        const value =
          control.action === 'admit' ? control.count : 'value' in control ? control.value : null;
        await sql.query(`select ngg_simulation.workshop_control($1, $2, $3)`, [
          id,
          control.action,
          value,
        ]);
      }
      return { workshop: await this.read(sql, id), affected };
    });
  }

  /**
   * The workshop's participant link. A new link replaces (revokes) the previous one, so a
   * link that was passed on by mistake can be withdrawn. Only the hash is stored; the address
   * is returned once.
   */
  async createLink(
    userId: string,
    id: string,
    appOrigin: string,
    options: { accessCode: boolean; requireSignIn: boolean } = {
      accessCode: false,
      requireSignIn: false,
    },
  ): Promise<{ url: string; workshop: Workshop; accessCode: string | null }> {
    return this.as(userId, async (sql) => {
      const workshop = await this.read(sql, id);
      if (workshop.status === 'closed' || workshop.status === 'cancelled') {
        throw new AppError('conflict', 'The workshop is closed');
      }
      if (new Date(workshop.endsAt).getTime() <= Date.now()) {
        throw new AppError('conflict', 'The workshop has ended');
      }
      await sql.query(
        `update ngg_simulation.participant_links set revoked_at = now()
          where workshop_id = $1 and revoked_at is null`,
        [id],
      );
      const { token, hash } = await newToken();
      const accessCode = options.accessCode ? generateAccessCode() : null;
      const salt = accessCode ? newSalt() : null;
      const codeHash = accessCode && salt ? await hashAccessCode(salt, accessCode) : null;
      // Room for reconnections on another device, never more than the link limit.
      const maxSessions = Math.min(500, Math.ceil(workshop.expectedParticipants * 1.2) + 2);
      await sql.query(
        `insert into ngg_simulation.participant_links
           (organization_id, simulation_id, version_id, workshop_id, token_hash, label,
            expires_at, max_sessions, access_code_hash, access_code_salt, require_sign_in)
         values ($1, $2, $3, $4, decode($5, 'hex'), $6, $7, $8, decode($9, 'hex'), decode($10, 'hex'), $11)`,
        [
          workshop.organizationId,
          workshop.simulationId,
          workshop.versionId,
          id,
          hash,
          workshop.name.slice(0, 120),
          workshop.endsAt,
          maxSessions,
          codeHash,
          salt ? toHex(salt) : null,
          options.requireSignIn,
        ],
      );
      return {
        url: `${appOrigin}/join/${token}`,
        workshop: await this.read(sql, id),
        accessCode,
      };
    });
  }

  /** Durable counts for the dashboard (the waiting room, sessions and feedback). */
  async counts(userId: string, id: string): Promise<WorkshopCounts> {
    return this.as(userId, async (sql) => {
      await this.read(sql, id);
      const [row] = await sql.query<Record<string, number | string>>(
        `select ngg_simulation.workshop_state(w) as state,
                (select count(*) from ngg_simulation.workshop_admissions a
                  where a.workshop_id = w.id and a.status = 'waiting'
                    and a.last_seen_at > now() - make_interval(secs => ${PRESENT_SECONDS})) as waiting,
                (select count(*) from ngg_simulation.workshop_admissions a
                  where a.workshop_id = w.id and a.admitted_at > now() - interval '1 minute')
                  as admitted_last_minute,
                (select count(*) from ngg_simulation.simulation_sessions s
                  where s.workshop_id = w.id and s.status = 'active') as active,
                (select count(*) from ngg_simulation.simulation_sessions s
                  where s.workshop_id = w.id and s.status <> 'active') as completed,
                (select count(*) from ngg_simulation.simulation_sessions s
                  where s.workshop_id = w.id) as admitted,
                (select count(*) from ngg_simulation.simulation_sessions s
                   join ngg_simulation.evaluation_results e on e.session_id = s.id
                  where s.workshop_id = w.id) as ready,
                (select count(*) from ngg_simulation.simulation_sessions s
                  where s.workshop_id = w.id and s.status <> 'active' and s.turn_count > 0
                    and s.evaluation_cancelled_at is null
                    and not exists (select 1 from ngg_simulation.evaluation_results e
                                     where e.session_id = s.id)) as pending,
                (select count(*) from ngg_simulation.simulation_sessions s
                  where s.workshop_id = w.id and s.evaluation_cancelled_at is not null
                    and not exists (select 1 from ngg_simulation.evaluation_results e
                                     where e.session_id = s.id)) as cancelled,
                (select coalesce(sum(greatest(0, coalesce(s.max_turns, w.max_turns) - s.turn_count)), 0)
                   from ngg_simulation.simulation_sessions s
                  where s.workshop_id = w.id and s.status = 'active') as remaining_turns
           from ngg_simulation.workshops w
          where w.id = $1`,
        [id],
      );
      const n = (key: string) => Number(row?.[key] ?? 0);
      const active = n('active');
      const pending = n('pending');
      return {
        state: (row?.state as WorkshopCounts['state'] | undefined) ?? 'closed',
        waiting: n('waiting'),
        active,
        completed: n('completed'),
        admitted: n('admitted'),
        admittedLastMinute: n('admitted_last_minute'),
        evaluationsReady: n('ready'),
        evaluationsPending: pending,
        evaluationsCancelled: n('cancelled'),
        committedRequests: Math.ceil(
          n('remaining_turns') * (1 + DIALOGUE_RETRY_ALLOWANCE) +
            (active + pending) * (1 + EVALUATION_RETRY_ALLOWANCE),
        ),
      };
    });
  }

  /** Finished sessions whose feedback is still to be prepared, oldest first. */
  async pendingSessions(userId: string, id: string, limit: number): Promise<string[]> {
    return this.as(userId, async (sql) => {
      await this.read(sql, id);
      const rows = await sql.query<{ id: string }>(
        `select s.id from ngg_simulation.simulation_sessions s
          where s.workshop_id = $1 and s.status <> 'active' and s.turn_count > 0
            and s.evaluation_cancelled_at is null
            and not exists (select 1 from ngg_simulation.evaluation_results e where e.session_id = s.id)
          order by coalesce(s.ended_at, s.last_activity_at), s.id
          limit $2`,
        [id, limit],
      );
      return rows.map((row) => row.id);
    });
  }

  /** What capacity planning needs from the database: the version's projections and limits. */
  async capacityInputs(
    userId: string,
    versionId: string,
  ): Promise<{
    character: SimulationDefinition;
    evaluator: SimulationDefinition;
    database: DatabaseLimits | null;
  }> {
    return this.as(userId, async (sql) => {
      if (!UUID.test(versionId)) throw new AppError('not_found', 'Version not found');
      const [row] = await sql.query<{ character: unknown; evaluator: unknown }>(
        `select d.character, d.evaluator
           from ngg_simulation.version_definitions d
           join ngg_simulation.simulation_versions v on v.id = d.version_id
          where d.version_id = $1 and v.status = 'published'`,
        [versionId],
      );
      if (!row) throw new AppError('not_found', 'Version not found');
      const character = upgradeDefinition(row.character);
      const evaluator = upgradeDefinition(row.evaluator);
      if (!character.ok || !evaluator.ok) {
        console.error(JSON.stringify({ event: 'published_version_invalid', versionId }));
        throw new AppError('internal_error', 'The simulation could not be loaded');
      }
      const [limits] = await sql.query<{
        max_concurrent_sessions: number;
        max_concurrent_sessions_per_org: number;
        max_sessions_per_org_per_day: number;
        requests_per_minute_per_session: number;
        link_redemptions_per_minute: number;
      }>('select * from ngg_simulation.session_limits()');
      return {
        character: character.definition,
        evaluator: evaluator.definition,
        database: limits
          ? {
              maxConcurrentSessions: Number(limits.max_concurrent_sessions),
              maxConcurrentSessionsPerOrg: Number(limits.max_concurrent_sessions_per_org),
              maxSessionsPerOrgPerDay: Number(limits.max_sessions_per_org_per_day),
              requestsPerMinutePerSession: Number(limits.requests_per_minute_per_session),
              linkRedemptionsPerMinute: Number(limits.link_redemptions_per_minute),
            }
          : null,
      };
    });
  }
}
