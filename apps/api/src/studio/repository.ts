import { BUILDER_SCHEMA_VERSION, upgradeDefinition } from '@ngg/shared';
import type {
  KnowledgeBaseOption,
  SaveDraftResponse,
  SimulationCategory,
  SimulationDefinition,
  SimulationStatus,
  StudioSimulationDetail,
  StudioSimulationRow,
} from '@ngg/shared';
import type { Database, SqlClient, UserRequest } from '../db/database';
import { AppError } from '../http/errors';

/**
 * Builder persistence in schema ngg_simulation, always as the signed-in creator: every query
 * runs inside begin_user_request, so row level security decides what the creator may read
 * and write (organisation administrators and creators edit; viewers see the register only).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EDITOR_ROLES = ['org_admin', 'creator'];
const REGISTER_LIMIT = 500;

interface RowRecord extends Record<string, unknown> {
  id: string;
  reference: string;
  title: string;
  category: SimulationCategory;
  status: SimulationStatus;
  organization_id: string;
  organization_name: string;
  sim_updated_at: Date | string;
  revision: number | null;
  draft_updated_at: Date | string | null;
  draft_name: string | null;
  client_name: string | null;
  estimated_minutes: number | null;
  max_turns: number | null;
  criteria_count: number | null;
  can_edit: boolean;
}

const ROW_SELECT = `
  select s.id, s.reference, s.title, s.category, s.status, s.organization_id,
         o.name as organization_name, s.updated_at as sim_updated_at,
         d.revision, d.updated_at as draft_updated_at,
         d.definition -> 'general' ->> 'name' as draft_name,
         d.definition -> 'general' ->> 'clientName' as client_name,
         (d.definition -> 'general' ->> 'estimatedMinutes')::int as estimated_minutes,
         (d.definition -> 'advanced' ->> 'maxTurns')::int as max_turns,
         pg_catalog.jsonb_array_length(coalesce(d.definition -> 'evaluation' -> 'criteria', '[]'::jsonb))::int
           as criteria_count,
         ngg_simulation.has_org_role(s.organization_id, array['org_admin', 'creator']) as can_edit
    from ngg_simulation.simulations s
    join ngg_simulation.organizations o on o.id = s.organization_id
    left join ngg_simulation.simulation_drafts d on d.simulation_id = s.id`;

const iso = (value: Date | string) => new Date(value).toISOString();

function toRow(record: RowRecord): StudioSimulationRow {
  const updated = [record.sim_updated_at, record.draft_updated_at]
    .filter((value): value is Date | string => value !== null)
    .map(iso)
    .sort()
    .at(-1);
  const draftName = record.draft_name?.trim() ?? '';
  // A placeholder title (the reference) is stored while a draft has no name yet.
  const title = record.revision === null ? record.title : draftName;
  return {
    id: record.id,
    reference: record.reference,
    title: title === record.reference ? '' : title,
    category: record.category,
    status: record.status,
    clientName: record.client_name ?? '',
    organizationId: record.organization_id,
    organizationName: record.organization_name,
    estimatedMinutes: record.estimated_minutes,
    maxTurns: record.max_turns,
    criteriaCount: record.criteria_count ?? 0,
    revision: record.revision ?? 1,
    updatedAt: updated ?? iso(record.sim_updated_at),
    source: 'database',
    canEdit: record.can_edit && record.status !== 'archived',
  };
}

export function requireAccess(request: UserRequest): void {
  if (request.status === 'rate_limited') throw new AppError('rate_limited', 'Too many requests');
  if (request.status !== 'ok') {
    throw new AppError('no_app_access', 'This account has no access to NGG Simulation Studio');
  }
}

/**
 * A stored definition is data from outside the Worker: validate it before use. Drafts saved
 * under an older schema version are upgraded on read (and saved as the current version).
 */
function parseStored(value: unknown, simulationId: string, version?: number): SimulationDefinition {
  const parsed = upgradeDefinition(value, version);
  if (!parsed.ok) {
    console.error(JSON.stringify({ event: 'stored_definition_invalid', simulationId }));
    throw new AppError('internal_error', 'The stored simulation could not be read');
  }
  return parsed.definition;
}

const titleFor = (definition: SimulationDefinition, reference: string) =>
  definition.general.name.trim() || reference;

export class StudioRepository {
  constructor(private readonly db: Database) {}

  private as<T>(userId: string, fn: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.db.asUser(userId, async (sql, request) => {
      requireAccess(request);
      return fn(sql);
    });
  }

  async list(userId: string): Promise<StudioSimulationRow[]> {
    return this.as(userId, async (sql) => {
      const records = await sql.query<RowRecord>(
        `${ROW_SELECT}
          order by greatest(s.updated_at, coalesce(d.updated_at, s.updated_at)) desc
          limit ${REGISTER_LIMIT}`,
      );
      return records.map(toRow);
    });
  }

  async get(userId: string, id: string): Promise<StudioSimulationDetail> {
    if (!UUID.test(id)) throw new AppError('not_found', 'Simulation not found');
    return this.as(userId, (sql) => this.load(sql, id));
  }

  private async load(sql: SqlClient, id: string): Promise<StudioSimulationDetail> {
    const [record] = await sql.query<RowRecord & { definition: unknown; schema_version: number }>(
      `${ROW_SELECT.replace('d.revision,', 'd.revision, d.definition, d.schema_version,')} where s.id = $1`,
      [id],
    );
    if (!record) throw new AppError('not_found', 'Simulation not found');
    if (record.revision === null) {
      // Viewers see the register but not the hidden configuration.
      throw new AppError(record.can_edit ? 'not_found' : 'forbidden', 'The draft is not available');
    }
    return {
      simulation: toRow(record),
      definition: parseStored(record.definition, id, record.schema_version),
    };
  }

  /** Organisations in which the user may create simulations. */
  private async editorOrganizations(sql: SqlClient): Promise<string[]> {
    const rows = await sql.query<{ id: string }>(
      'select id from ngg_simulation.actor_org_ids($1::text[]) as id',
      [EDITOR_ROLES],
    );
    return rows.map((row) => row.id);
  }

  private async sanitizeKnowledge(
    sql: SqlClient,
    organizationId: string,
    definition: SimulationDefinition,
  ): Promise<{ definition: SimulationDefinition; dropped: string[] }> {
    const refs = [...definition.knowledge.character, ...definition.knowledge.evaluator];
    if (refs.length === 0) return { definition, dropped: [] };
    const candidates = [...new Set(refs.filter((ref) => UUID.test(ref)))];
    const existing = new Set(
      candidates.length === 0
        ? []
        : (
            await sql.query<{ id: string }>(
              `select id from ngg_simulation.knowledge_bases
                where organization_id = $1 and id = any ($2::uuid[])`,
              [organizationId, candidates],
            )
          ).map((row) => row.id),
    );
    const keep = (list: readonly string[]) => [...new Set(list.filter((ref) => existing.has(ref)))];
    const dropped = [...new Set(refs.filter((ref) => !existing.has(ref)))];
    return {
      definition: {
        ...definition,
        knowledge: {
          character: keep(definition.knowledge.character),
          evaluator: keep(definition.knowledge.evaluator),
        },
      },
      dropped,
    };
  }

  async create(
    userId: string,
    input: { organizationId?: string | undefined; definition: SimulationDefinition },
  ): Promise<StudioSimulationDetail & { droppedKnowledge: string[] }> {
    return this.as(userId, async (sql) => {
      const editable = await this.editorOrganizations(sql);
      let organizationId = input.organizationId;
      if (organizationId === undefined) {
        if (editable.length === 0) throw new AppError('forbidden', 'No organisation to create in');
        if (editable.length > 1) {
          throw new AppError('validation_failed', 'Choose an organisation', [
            { path: 'organizationId', message: 'required' },
          ]);
        }
        organizationId = editable[0];
      }
      if (organizationId === undefined || !editable.includes(organizationId)) {
        throw new AppError('forbidden', 'Creating in this organisation is not allowed');
      }
      const id = await this.insert(sql, organizationId, input.definition);
      const { droppedKnowledge } = id;
      return { ...(await this.load(sql, id.id)), droppedKnowledge };
    });
  }

  private async insert(
    sql: SqlClient,
    organizationId: string,
    original: SimulationDefinition,
  ): Promise<{ id: string; droppedKnowledge: string[] }> {
    // Serialise reference allocation per organisation within this transaction.
    await sql.query('select pg_catalog.pg_advisory_xact_lock(4217, pg_catalog.hashtext($1))', [
      organizationId,
    ]);
    const [next] = await sql.query<{ n: number }>(
      `select (coalesce(max(substring(reference from 5)::int), 0) + 1)::int as n
         from ngg_simulation.simulations where organization_id = $1`,
      [organizationId],
    );
    const number = String(next?.n ?? 1).padStart(3, '0');
    const reference = `SIM-${number}`;
    const { definition, dropped } = await this.sanitizeKnowledge(sql, organizationId, original);
    const [simulation] = await sql.query<{ id: string }>(
      `insert into ngg_simulation.simulations (organization_id, slug, reference, title, category, status)
       values ($1, $2, $3, $4, $5, 'draft') returning id`,
      [
        organizationId,
        `sim-${number}`,
        reference,
        titleFor(definition, reference),
        definition.general.category,
      ],
    );
    if (!simulation) throw new AppError('internal_error', 'The simulation could not be created');
    await sql.query(
      `insert into ngg_simulation.simulation_drafts (simulation_id, organization_id, schema_version, definition)
       values ($1, $2, $3, $4::jsonb)`,
      [simulation.id, organizationId, BUILDER_SCHEMA_VERSION, JSON.stringify(definition)],
    );
    return { id: simulation.id, droppedKnowledge: dropped };
  }

  async saveDraft(
    userId: string,
    id: string,
    definition: SimulationDefinition,
    baseRevision: number,
  ): Promise<SaveDraftResponse> {
    if (!UUID.test(id)) throw new AppError('not_found', 'Simulation not found');
    return this.as(userId, async (sql) => {
      const [current] = await sql.query<{
        status: SimulationStatus;
        organization_id: string;
        reference: string;
        revision: number | null;
      }>(
        `select s.status, s.organization_id, s.reference, d.revision
           from ngg_simulation.simulations s
           left join ngg_simulation.simulation_drafts d on d.simulation_id = s.id
          where s.id = $1`,
        [id],
      );
      if (!current) throw new AppError('not_found', 'Simulation not found');
      if (current.revision === null) throw new AppError('forbidden', 'Editing is not allowed');
      if (current.status === 'archived') {
        throw new AppError('conflict', 'Archived simulations are read-only');
      }
      if (current.revision !== baseRevision) {
        throw new AppError('conflict', 'The draft was changed elsewhere');
      }
      const clean = await this.sanitizeKnowledge(sql, current.organization_id, definition);
      const [saved] = await sql.query<{ revision: number; updated_at: Date | string }>(
        `update ngg_simulation.simulation_drafts
            set definition = $1::jsonb, schema_version = $2
          where simulation_id = $3 and revision = $4
        returning revision, updated_at`,
        [JSON.stringify(clean.definition), BUILDER_SCHEMA_VERSION, id, baseRevision],
      );
      if (!saved) throw new AppError('conflict', 'The draft was changed elsewhere');
      await sql.query(
        `update ngg_simulation.simulations set title = $2, category = $3 where id = $1`,
        [id, titleFor(clean.definition, current.reference), clean.definition.general.category],
      );
      return {
        revision: saved.revision,
        updatedAt: iso(saved.updated_at),
        droppedKnowledge: clean.dropped,
      };
    });
  }

  async duplicate(userId: string, id: string, name: string): Promise<StudioSimulationDetail> {
    if (!UUID.test(id)) throw new AppError('not_found', 'Simulation not found');
    return this.as(userId, async (sql) => {
      const source = await this.load(sql, id);
      const organizationId = source.simulation.organizationId;
      if (
        organizationId === null ||
        !(await this.editorOrganizations(sql)).includes(organizationId)
      ) {
        throw new AppError('forbidden', 'Duplicating is not allowed');
      }
      const copy: SimulationDefinition = {
        ...source.definition,
        general: { ...source.definition.general, name },
      };
      const created = await this.insert(sql, organizationId, copy);
      return this.load(sql, created.id);
    });
  }

  async setStatus(
    userId: string,
    id: string,
    status: 'archived' | 'draft',
  ): Promise<StudioSimulationRow> {
    if (!UUID.test(id)) throw new AppError('not_found', 'Simulation not found');
    return this.as(userId, async (sql) => {
      const from = status === 'archived' ? 'draft' : 'archived';
      const updated = await sql.query<{ id: string }>(
        `update ngg_simulation.simulations set status = $2 where id = $1 and status = $3 returning id`,
        [id, status, from],
      );
      const [record] = await sql.query<RowRecord>(`${ROW_SELECT} where s.id = $1`, [id]);
      if (!record) throw new AppError('not_found', 'Simulation not found');
      if (updated.length === 0) {
        if (!record.can_edit) throw new AppError('forbidden', 'Changing the status is not allowed');
        if (record.status !== status) {
          throw new AppError('conflict', `Only a ${from} simulation can be set to ${status}`);
        }
      }
      return toRow(record);
    });
  }

  async knowledgeBases(userId: string, organizationId: string): Promise<KnowledgeBaseOption[]> {
    if (!UUID.test(organizationId)) throw new AppError('not_found', 'Organisation not found');
    return this.as(userId, async (sql) => {
      if (!(await this.editorOrganizations(sql)).includes(organizationId)) {
        throw new AppError('forbidden', 'Not allowed in this organisation');
      }
      const rows = await sql.query<{
        id: string;
        name: string;
        description: string;
        document_count: number;
        archived: boolean;
      }>(
        `select kb.id, kb.name, kb.description, kb.status = 'archived' as archived,
                (select count(*) from ngg_simulation.knowledge_sources s
                  where s.knowledge_base_id = kb.id and s.status = 'active'
                    and s.current_version_id is not null)::int as document_count
           from ngg_simulation.knowledge_bases kb
          where kb.organization_id = $1
          order by kb.status, kb.name
          limit 200`,
        [organizationId],
      );
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        documentCount: row.document_count,
        archived: row.archived,
      }));
    });
  }
}
