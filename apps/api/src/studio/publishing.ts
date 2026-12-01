import {
  BUILDER_SCHEMA_VERSION,
  definitionIssues,
  toParticipantView,
  upgradeDefinition,
} from '@ngg/shared';
import type {
  CreateLinkRequest,
  CreatedLink,
  ParticipantLink,
  PublishedVersion,
  PublishingState,
  SimulationDefinition,
} from '@ngg/shared';
import type { Database, SqlClient } from '../db/database';
import { AppError } from '../http/errors';
import { generateAccessCode, hashAccessCode, newSalt, toHex } from '../participant/access-code';
import { characterProjection, evaluatorProjection } from './projections';
import { requireAccess } from './repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const iso = (value: unknown) => new Date(value as string).toISOString();

/** 32 random bytes as URL-safe base64 (43 characters), and its SHA-256 as hex. */
export async function newToken(): Promise<{ token: string; hash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return { token, hash: await sha256Hex(token) };
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface LinkRecord extends Record<string, unknown> {
  id: string;
  version_id: string;
  version: number;
  label: string;
  expires_at: string;
  max_sessions: number;
  sessions_started: number;
  revoked_at: string | null;
  created_at: string;
  version_status: string;
  has_code: boolean;
  require_sign_in: boolean;
  max_concurrent: number | null;
  max_restarts: number | null;
}

function toLink(record: LinkRecord): ParticipantLink {
  const now = Date.now();
  const status: ParticipantLink['status'] = record.revoked_at
    ? 'revoked'
    : new Date(record.expires_at).getTime() <= now
      ? 'expired'
      : record.version_status !== 'published'
        ? 'unavailable'
        : record.sessions_started >= record.max_sessions
          ? 'exhausted'
          : 'active';
  return {
    id: record.id,
    versionId: record.version_id,
    version: Number(record.version),
    label: record.label,
    expiresAt: iso(record.expires_at),
    maxSessions: Number(record.max_sessions),
    sessionsStarted: Number(record.sessions_started),
    status,
    requiresCode: record.has_code,
    requireSignIn: record.require_sign_in,
    maxConcurrent: record.max_concurrent === null ? null : Number(record.max_concurrent),
    maxRestarts: record.max_restarts === null ? null : Number(record.max_restarts),
    createdAt: iso(record.created_at),
  };
}

/**
 * Publishing a draft as an immutable version, and participant links to published versions.
 * Everything runs as the signed-in creator under row level security; viewers can read neither
 * snapshots nor links.
 */
export class PublishingRepository {
  constructor(private readonly db: Database) {}

  private as<T>(userId: string, fn: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.db.asUser(userId, async (sql, request) => {
      requireAccess(request);
      return fn(sql);
    });
  }

  private async simulation(sql: SqlClient, id: string) {
    if (!UUID.test(id)) throw new AppError('not_found', 'Simulation not found');
    const [record] = await sql.query<{
      id: string;
      organization_id: string;
      status: string;
      can_edit: boolean;
    }>(
      `select s.id, s.organization_id, s.status,
              s.organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])) as can_edit
         from ngg_simulation.simulations s where s.id = $1`,
      [id],
    );
    if (!record) throw new AppError('not_found', 'Simulation not found');
    if (!record.can_edit) throw new AppError('forbidden', 'Publishing is not allowed');
    return record;
  }

  async state(userId: string, simulationId: string): Promise<PublishingState> {
    return this.as(userId, async (sql) => {
      await this.simulation(sql, simulationId);
      return this.read(sql, simulationId);
    });
  }

  private async read(sql: SqlClient, simulationId: string): Promise<PublishingState> {
    const versions = await sql.query<{
      id: string;
      version: number;
      status: 'published' | 'retired';
      title: string;
      published_at: string;
      sessions: string;
    }>(
      `select v.id, v.version, v.status, v.title, v.published_at,
              (select count(*) from ngg_simulation.simulation_sessions s where s.version_id = v.id) as sessions
         from ngg_simulation.simulation_versions v
        where v.simulation_id = $1 and v.status <> 'draft'
        order by v.version desc`,
      [simulationId],
    );
    const links = await sql.query<LinkRecord>(
      `select l.id, l.version_id, v.version, l.label, l.expires_at, l.max_sessions, l.sessions_started,
              l.revoked_at, l.created_at, v.status as version_status,
              l.access_code_salt is not null as has_code, l.require_sign_in, l.max_concurrent,
              l.max_restarts
         from ngg_simulation.participant_links l
         join ngg_simulation.simulation_versions v on v.id = l.version_id
        where l.simulation_id = $1
        order by l.created_at desc
        limit 100`,
      [simulationId],
    );
    const [draft] = await sql.query<{ updated_at: string }>(
      `select updated_at from ngg_simulation.simulation_drafts where simulation_id = $1`,
      [simulationId],
    );
    const latest = versions[0];
    return {
      versions: versions.map<PublishedVersion>((v) => ({
        id: v.id,
        version: Number(v.version),
        status: v.status,
        title: v.title,
        publishedAt: iso(v.published_at),
        sessions: Number(v.sessions),
      })),
      links: links.map(toLink),
      draftChanged:
        !latest ||
        (draft !== undefined &&
          new Date(draft.updated_at).getTime() > new Date(latest.published_at).getTime()),
    };
  }

  /**
   * Publishes the draft as the next version: a participant-safe brief, the character and
   * evaluator projections, the knowledge assignments, and the minimal rows the Phase 3
   * runtime functions expect. The draft must be complete and unchanged since the creator
   * reviewed it (revision check).
   */
  async publish(userId: string, simulationId: string, revision: number): Promise<PublishingState> {
    return this.as(userId, async (sql) => {
      const simulation = await this.simulation(sql, simulationId);
      if (simulation.status === 'archived') {
        throw new AppError('conflict', 'An archived simulation cannot be published');
      }
      const [draft] = await sql.query<{
        definition: unknown;
        schema_version: number;
        revision: number;
      }>(
        `select definition, schema_version, revision from ngg_simulation.simulation_drafts
          where simulation_id = $1 for update`,
        [simulationId],
      );
      if (!draft) throw new AppError('not_found', 'The draft is not available');
      if (Number(draft.revision) !== revision) {
        throw new AppError('conflict', 'The draft changed since it was reviewed');
      }
      const parsed = upgradeDefinition(draft.definition, Number(draft.schema_version));
      if (!parsed.ok)
        throw new AppError('internal_error', 'The stored simulation could not be read');
      const definition = await this.keepExistingKnowledge(
        sql,
        simulation.organization_id,
        parsed.definition,
      );
      const issues = definitionIssues(definition);
      if (issues.length > 0) {
        throw new AppError(
          'validation_failed',
          'The simulation is not ready to publish',
          issues.map((issue) => ({ path: issue.path, message: issue.code })),
        );
      }

      const [next] = await sql.query<{ version: number }>(
        `select coalesce(max(version), 0) + 1 as version from ngg_simulation.simulation_versions
          where simulation_id = $1`,
        [simulationId],
      );
      const { general, character, advanced, evaluation } = definition;
      const [version] = await sql.query<{ id: string }>(
        `insert into ngg_simulation.simulation_versions
           (organization_id, simulation_id, version, locale, title, summary, estimated_minutes, max_turns,
            data_classification, learner_brief)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, '{}'::jsonb)
         returning id`,
        [
          simulation.organization_id,
          simulationId,
          Number(next?.version ?? 1),
          character.language,
          general.name.trim(),
          general.description.trim(),
          general.estimatedMinutes ?? 10,
          advanced.maxTurns ?? 2,
          general.dataClassification,
        ],
      );
      if (!version) throw new AppError('internal_error', 'The version could not be created');
      await sql.query(
        `update ngg_simulation.simulation_versions set learner_brief = $2 where id = $1`,
        [version.id, JSON.stringify(toParticipantView(version.id, definition))],
      );
      await sql.query(
        `insert into ngg_simulation.character_configs (version_id, organization_id, name, role_title, opening_line)
         values ($1, $2, $3, $4, $5)`,
        [
          version.id,
          simulation.organization_id,
          character.name.trim(),
          character.roleTitle.trim(),
          character.openingMessage.trim(),
        ],
      );
      await sql.query(
        `insert into ngg_simulation.evaluation_rubrics (version_id, organization_id, criteria, passing_score)
         values ($1, $2, $3, $4)`,
        [
          version.id,
          simulation.organization_id,
          JSON.stringify(
            evaluation.criteria.map((c) => ({ id: c.id, label: c.label.trim(), weight: c.weight })),
          ),
          evaluation.passingScore ?? 0,
        ],
      );
      await sql.query(
        `insert into ngg_simulation.version_definitions (version_id, organization_id, schema_version, character, evaluator)
         values ($1, $2, $3, $4, $5)`,
        [
          version.id,
          simulation.organization_id,
          BUILDER_SCHEMA_VERSION,
          JSON.stringify(characterProjection(definition)),
          JSON.stringify(evaluatorProjection(definition)),
        ],
      );
      const knowledge = [
        ...new Set([...definition.knowledge.character, ...definition.knowledge.evaluator]),
      ];
      if (knowledge.length > 0) {
        await sql.query(
          `insert into ngg_simulation.simulation_version_knowledge (version_id, knowledge_base_id, organization_id)
           select $1, pg_catalog.unnest($2::uuid[]), $3`,
          [version.id, knowledge, simulation.organization_id],
        );
      }
      await sql.query(
        `update ngg_simulation.simulation_versions set status = 'published' where id = $1`,
        [version.id],
      );
      await sql.query(
        `update ngg_simulation.simulations set status = 'published' where id = $1 and status = 'draft'`,
        [simulationId],
      );
      return this.read(sql, simulationId);
    });
  }

  /** Knowledge references that no longer exist in the organisation are not published. */
  private async keepExistingKnowledge(
    sql: SqlClient,
    organizationId: string,
    definition: SimulationDefinition,
  ): Promise<SimulationDefinition> {
    const refs = [
      ...new Set([...definition.knowledge.character, ...definition.knowledge.evaluator]),
    ].filter((ref) => UUID.test(ref));
    const existing = new Set(
      refs.length === 0
        ? []
        : (
            await sql.query<{ id: string }>(
              `select id from ngg_simulation.knowledge_bases where organization_id = $1 and id = any ($2::uuid[])`,
              [organizationId, refs],
            )
          ).map((row) => row.id),
    );
    const keep = (list: readonly string[]) => [...new Set(list.filter((ref) => existing.has(ref)))];
    return {
      ...definition,
      knowledge: {
        character: keep(definition.knowledge.character),
        evaluator: keep(definition.knowledge.evaluator),
      },
    };
  }

  async createLink(
    userId: string,
    simulationId: string,
    request: CreateLinkRequest,
    appOrigin: string,
  ): Promise<CreatedLink> {
    return this.as(userId, async (sql) => {
      const simulation = await this.simulation(sql, simulationId);
      const [version] = await sql.query<{ id: string }>(
        `select id from ngg_simulation.simulation_versions
          where id = $1 and simulation_id = $2 and status = 'published'`,
        [request.versionId, simulationId],
      );
      if (!version) throw new AppError('conflict', 'Links can only point to a published version');
      const { token, hash } = await newToken();
      // The access code is generated here and shown once; only a salted hash is stored.
      const accessCode = request.accessCode ? generateAccessCode() : null;
      const salt = accessCode ? newSalt() : null;
      const codeHash = accessCode && salt ? await hashAccessCode(salt, accessCode) : null;
      const [record] = await sql.query<{ id: string }>(
        `insert into ngg_simulation.participant_links
           (organization_id, simulation_id, version_id, token_hash, label, expires_at, max_sessions,
            access_code_hash, access_code_salt, require_sign_in, max_concurrent, max_restarts)
         values ($1, $2, $3, decode($4, 'hex'), $5, now() + make_interval(days => $6), $7,
                 decode($8, 'hex'), decode($9, 'hex'), $10, $11, $12)
         returning id`,
        [
          simulation.organization_id,
          simulationId,
          version.id,
          hash,
          request.label,
          request.expiresInDays,
          request.maxSessions,
          codeHash,
          salt ? toHex(salt) : null,
          request.requireSignIn ?? false,
          request.maxConcurrent ?? null,
          request.maxRestarts ?? null,
        ],
      );
      const state = await this.read(sql, simulationId);
      const link = state.links.find((l) => l.id === record?.id);
      if (!link) throw new AppError('internal_error', 'The link could not be created');
      return { link, url: `${appOrigin}/join/${token}`, accessCode };
    });
  }

  /**
   * Retires every published version: links stop admitting new participants, sessions already
   * started keep their version. Publishing again creates a new version (audited in the database).
   */
  async unpublish(userId: string, simulationId: string): Promise<PublishingState> {
    return this.as(userId, async (sql) => {
      await this.simulation(sql, simulationId);
      await sql.query('select ngg_simulation.unpublish_simulation($1)', [simulationId]);
      return this.read(sql, simulationId);
    });
  }

  async revokeLink(userId: string, simulationId: string, linkId: string): Promise<PublishingState> {
    return this.as(userId, async (sql) => {
      await this.simulation(sql, simulationId);
      if (!UUID.test(linkId)) throw new AppError('not_found', 'Link not found');
      const updated = await sql.query(
        `update ngg_simulation.participant_links set revoked_at = now()
          where id = $1 and simulation_id = $2 and revoked_at is null returning id`,
        [linkId, simulationId],
      );
      if (updated.length === 0)
        throw new AppError('not_found', 'Link not found or already revoked');
      return this.read(sql, simulationId);
    });
  }
}
