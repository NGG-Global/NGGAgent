import { z } from 'zod';
import {
  SimulationDefinitionSchema,
  upgradeDefinition,
  StudioSimulationRowSchema,
  createBlankDefinition,
} from '@ngg/shared';
import type {
  CreateSimulationSource,
  EvaluationResponse,
  KnowledgeBaseOption,
  RehearsalEvaluationRequest,
  RehearsalTurnRequest,
  SaveDraftResponse,
  SimulationDefinition,
  SimulationTemplate,
  StudioSimulationDetail,
  StudioSimulationRow,
  TurnResponse,
} from '@ngg/shared';
import { ApiRequestError, studioApi } from '../../lib/api';
import type { RequestKeys } from '../../lib/api';
import { readStorage, writeStorage } from '../../lib/storage';

/**
 * Where the builder keeps simulations. Signed-in creators use the database through
 * `/api/studio`; demo mode keeps drafts in this browser and reads the built-in examples,
 * templates and rehearsal from `/api/demo/studio`. Screens use this interface only.
 */
export interface StudioStore {
  readonly kind: 'server' | 'browser';
  list(signal?: AbortSignal): Promise<StudioSimulationRow[]>;
  get(id: string, signal?: AbortSignal): Promise<StudioSimulationDetail>;
  create(source: CreateSimulationSource, organizationId?: string): Promise<StudioSimulationDetail>;
  save(
    id: string,
    definition: SimulationDefinition,
    baseRevision: number,
    signal?: AbortSignal,
  ): Promise<SaveDraftResponse>;
  duplicate(id: string, name: string): Promise<StudioSimulationDetail>;
  setStatus(id: string, status: 'archived' | 'draft'): Promise<StudioSimulationRow>;
  templates(signal?: AbortSignal): Promise<SimulationTemplate[]>;
  knowledgeBases(
    organizationId: string | null,
    signal?: AbortSignal,
  ): Promise<KnowledgeBaseOption[]>;
  rehearseTurn(
    body: RehearsalTurnRequest,
    signal?: AbortSignal,
    keys?: RequestKeys,
  ): Promise<TurnResponse>;
  rehearseEvaluation(
    body: RehearsalEvaluationRequest,
    signal?: AbortSignal,
  ): Promise<EvaluationResponse>;
}

export function createServerStore(): StudioStore {
  const remote = studioApi('/api/studio');
  return {
    kind: 'server',
    list: remote.list,
    get: remote.get,
    create: (source, organizationId) =>
      remote.create({ source, ...(organizationId ? { organizationId } : {}) }),
    save: (id, definition, baseRevision, signal) =>
      remote.saveDraft(id, { definition, baseRevision }, signal),
    duplicate: remote.duplicate,
    setStatus: (id, status) => (status === 'archived' ? remote.archive(id) : remote.restore(id)),
    templates: remote.templates,
    knowledgeBases: remote.knowledgeBases,
    rehearseTurn: remote.rehearseTurn,
    rehearseEvaluation: remote.rehearseEvaluation,
  };
}

// ---------------------------------------------------------------------------------------------
// Browser store (demo mode)
// ---------------------------------------------------------------------------------------------

const STORAGE_KEY = 'ngg.studio.builder.v1';

const StoredSchema = z.record(
  z.string(),
  z.object({ row: StudioSimulationRowSchema, definition: SimulationDefinitionSchema }),
);
type Stored = z.infer<typeof StoredSchema>;

function readLocal(): Stored {
  return (
    readStorage('local', STORAGE_KEY, (value) => {
      if (typeof value !== 'object' || value === null) return null;
      // Keep every valid entry, even if another one is damaged. Drafts saved by an earlier
      // version of the builder are upgraded to the current definition schema.
      const entries = Object.entries(value as Record<string, unknown>).flatMap(([key, entry]) => {
        const row = z
          .object({ row: StudioSimulationRowSchema, definition: z.unknown() })
          .safeParse(entry);
        if (!row.success) return [];
        const upgraded = upgradeDefinition(row.data.definition);
        return upgraded.ok
          ? [[key, { row: row.data.row, definition: upgraded.definition }] as const]
          : [];
      });
      return StoredSchema.parse(Object.fromEntries(entries));
    }) ?? {}
  );
}

function writeLocal(stored: Stored): void {
  writeStorage('local', STORAGE_KEY, stored);
}

/** Register fields that follow from the definition. */
export function rowFields(definition: SimulationDefinition) {
  return {
    title: definition.general.name.trim(),
    category: definition.general.category,
    clientName: definition.general.clientName.trim(),
    estimatedMinutes: definition.general.estimatedMinutes,
    maxTurns: definition.advanced.maxTurns,
    criteriaCount: definition.evaluation.criteria.length,
  };
}

const notFound = () => new ApiRequestError('not_found', 404, 'Simulation not found');

function nextReference(rows: readonly StudioSimulationRow[]): string {
  const highest = rows.reduce(
    (max, row) => Math.max(max, Number(row.reference.replace(/\D/g, '')) || 0),
    0,
  );
  return `SIM-${String(highest + 1).padStart(3, '0')}`;
}

function newLocalId(): string {
  const random = crypto.getRandomValues(new Uint32Array(2));
  return `draft-${Array.from(random, (n) => n.toString(36)).join('')}`;
}

export function createBrowserStore(): StudioStore {
  const demo = studioApi('/api/demo/studio');

  async function allRows(signal?: AbortSignal): Promise<StudioSimulationRow[]> {
    const examples = await demo.list(signal);
    const local = Object.values(readLocal()).map((entry) => entry.row);
    return [...local, ...examples].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async function get(id: string, signal?: AbortSignal): Promise<StudioSimulationDetail> {
    const local = readLocal()[id];
    if (local) return { simulation: local.row, definition: local.definition };
    return demo.get(id, signal);
  }

  async function insert(definition: SimulationDefinition): Promise<StudioSimulationDetail> {
    const rows = await allRows();
    const row: StudioSimulationRow = {
      id: newLocalId(),
      reference: nextReference(rows),
      ...rowFields(definition),
      status: 'draft',
      organizationId: null,
      organizationName: null,
      revision: 1,
      updatedAt: new Date().toISOString(),
      source: 'browser',
      canEdit: true,
    };
    writeLocal({ ...readLocal(), [row.id]: { row, definition } });
    return { simulation: row, definition };
  }

  return {
    kind: 'browser',
    list: allRows,
    get,
    async create(source) {
      switch (source.kind) {
        case 'blank':
          return insert(createBlankDefinition(source.locale));
        case 'import':
          return insert(source.definition);
        case 'template': {
          const template = (await demo.templates()).find((t) => t.id === source.templateId);
          if (!template) throw notFound();
          return insert(structuredClone(template.definition));
        }
      }
    },
    async save(id, definition, baseRevision) {
      const stored = readLocal();
      const entry = stored[id];
      if (!entry) throw notFound();
      if (entry.row.status === 'archived' || !entry.row.canEdit) {
        throw new ApiRequestError('conflict', 409, 'Read-only');
      }
      // Another tab may have saved in the meantime.
      if (entry.row.revision !== baseRevision) {
        throw new ApiRequestError('conflict', 409, 'The draft was changed elsewhere');
      }
      const row: StudioSimulationRow = {
        ...entry.row,
        ...rowFields(definition),
        revision: baseRevision + 1,
        updatedAt: new Date().toISOString(),
      };
      writeLocal({ ...stored, [id]: { row, definition } });
      return { revision: row.revision, updatedAt: row.updatedAt, droppedKnowledge: [] };
    },
    async duplicate(id, name) {
      const source = await get(id);
      return insert({ ...source.definition, general: { ...source.definition.general, name } });
    },
    async setStatus(id, status) {
      const stored = readLocal();
      const entry = stored[id];
      if (!entry) throw new ApiRequestError('forbidden', 403, 'Examples cannot be archived');
      const row: StudioSimulationRow = {
        ...entry.row,
        status,
        canEdit: status !== 'archived',
        updatedAt: new Date().toISOString(),
      };
      writeLocal({ ...stored, [id]: { ...entry, row } });
      return row;
    },
    templates: demo.templates,
    knowledgeBases: (_organizationId, signal) => demo.knowledgeBases(null, signal),
    rehearseTurn: demo.rehearseTurn,
    rehearseEvaluation: demo.rehearseEvaluation,
  };
}
