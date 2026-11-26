import { z } from 'zod';
import { SimulationSchema } from '@ngg/shared';
import type {
  DataClassification,
  Locale,
  Simulation,
  SimulationCategory,
  SimulationStatus,
} from '@ngg/shared';
import type { MessageKey, MessageParams } from '../../i18n/types';
import { readStorage, writeStorage } from '../../lib/storage';

/**
 * Form state for the simulation editor. Numbers are kept as strings while editing so a
 * half-typed value never jumps; they are coerced and validated with the shared schema.
 */
export interface EditorDraft {
  id: string;
  reference: string;
  version: number;
  status: SimulationStatus;
  clientName: string;
  title: string;
  category: SimulationCategory;
  locale: Locale;
  summary: string;
  estimatedMinutes: string;
  dataClassification: DataClassification;
  persona: {
    name: string;
    role: string;
    background: string;
    personality: string;
    hiddenMotivation: string;
    speakingStyle: string;
    openingLine: string;
  };
  scenario: {
    learnerRole: string;
    learnerBriefing: string;
    objectives: string[];
    maxTurns: string;
  };
  rubric: {
    passingScore: string;
    criteria: { id: string; label: string; description: string; weight: string }[];
  };
}

export type EditorTab =
  'details' | 'character' | 'scenario' | 'evaluation' | 'knowledge' | 'test' | 'publish';

export function fromSimulation(simulation: Simulation): EditorDraft {
  return {
    id: simulation.id,
    reference: simulation.reference,
    version: simulation.version,
    status: simulation.status,
    clientName: simulation.clientName,
    title: simulation.title,
    category: simulation.category,
    locale: simulation.locale,
    summary: simulation.summary,
    estimatedMinutes: String(simulation.estimatedMinutes),
    dataClassification: simulation.dataClassification,
    persona: { ...simulation.persona },
    scenario: {
      learnerRole: simulation.scenario.learnerRole,
      learnerBriefing: simulation.scenario.learnerBriefing,
      objectives: [...simulation.scenario.objectives],
      maxTurns: String(simulation.scenario.maxTurns),
    },
    rubric: {
      passingScore: String(simulation.rubric.passingScore),
      criteria: simulation.rubric.criteria.map((criterion) => ({
        ...criterion,
        weight: String(criterion.weight),
      })),
    },
  };
}

export function emptyDraft(id: string, reference: string): EditorDraft {
  return {
    id,
    reference,
    version: 1,
    status: 'draft',
    clientName: '',
    title: '',
    category: 'managerial-feedback',
    locale: 'he',
    summary: '',
    estimatedMinutes: '10',
    dataClassification: 'fictional',
    persona: {
      name: '',
      role: '',
      background: '',
      personality: '',
      hiddenMotivation: '',
      speakingStyle: '',
      openingLine: '',
    },
    scenario: { learnerRole: '', learnerBriefing: '', objectives: [''], maxTurns: '8' },
    rubric: {
      passingScore: '70',
      criteria: [{ id: 'criterion-1', label: '', description: '', weight: '3' }],
    },
  };
}

const toInt = (value: string) => (value.trim() === '' ? Number.NaN : Number(value));

function toCandidate(draft: EditorDraft, updatedAt: string): unknown {
  return {
    ...draft,
    updatedAt,
    estimatedMinutes: toInt(draft.estimatedMinutes),
    scenario: { ...draft.scenario, maxTurns: toInt(draft.scenario.maxTurns) },
    rubric: {
      passingScore: toInt(draft.rubric.passingScore),
      criteria: draft.rubric.criteria.map((criterion) => ({
        ...criterion,
        weight: toInt(criterion.weight),
      })),
    },
  };
}

export interface FieldIssue {
  path: string;
  tab: EditorTab;
  message: MessageKey;
  params?: MessageParams;
}

const NUMBER_RANGES: Record<string, [number, number]> = {
  estimatedMinutes: [1, 120],
  'scenario.maxTurns': [2, 60],
  'rubric.passingScore': [0, 100],
};

function tabFor(path: string): EditorTab {
  if (path.startsWith('persona.')) return 'character';
  if (path.startsWith('scenario.')) return 'scenario';
  if (path.startsWith('rubric.')) return 'evaluation';
  return 'details';
}

function rangeFor(path: string): [number, number] {
  if (/^rubric\.criteria\.\d+\.weight$/.test(path)) return [1, 5];
  return NUMBER_RANGES[path] ?? [0, 100];
}

/** Validates against the same schema the API uses, then adds the pilot's fictional-only rule. */
export function validateDraft(draft: EditorDraft): FieldIssue[] {
  const result = SimulationSchema.safeParse(toCandidate(draft, new Date(0).toISOString()));
  const issues: FieldIssue[] = [];
  const seen = new Set<string>();

  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.map(String).join('.');
      if (seen.has(path)) continue;
      seen.add(path);
      const tab = tabFor(path);
      if (issue.code === 'too_big' && issue.origin === 'string') {
        issues.push({
          path,
          tab,
          message: 'editor.validation.tooLong',
          params: { max: Number(issue.maximum) },
        });
      } else if (issue.code === 'too_small' && issue.origin === 'array') {
        issues.push({ path, tab, message: 'editor.validation.minItems' });
      } else if (
        issue.code === 'invalid_type' ||
        ((issue.code === 'too_small' || issue.code === 'too_big') && issue.origin === 'number')
      ) {
        const [min, max] = rangeFor(path);
        issues.push({ path, tab, message: 'editor.validation.range', params: { min, max } });
      } else {
        issues.push({ path, tab, message: 'editor.validation.required' });
      }
    }
  }
  if (draft.dataClassification !== 'fictional' && !seen.has('dataClassification')) {
    issues.push({
      path: 'dataClassification',
      tab: 'details',
      message: 'editor.validation.fictionalOnly',
    });
  }
  return issues;
}

/** Stable DOM id for a field path, used by the publish checklist to move focus. */
export const fieldId = (path: string) => `field-${path.replace(/\./g, '-')}`;

// ---------------------------------------------------------------------------------------------
// Browser-local draft storage (demo only; server storage arrives with the identity phase).
// ---------------------------------------------------------------------------------------------

const STORAGE_KEY = 'ngg.studio.drafts.v1';

export interface StoredDraft {
  savedAt: string;
  draft: EditorDraft;
}

const StoredDraftsSchema = z.record(
  z.string(),
  z.object({
    savedAt: z.string(),
    draft: z.custom<EditorDraft>((value) => typeof value === 'object' && value !== null),
  }),
);

export function readLocalDrafts(): Record<string, StoredDraft> {
  return (
    readStorage('local', STORAGE_KEY, (value) => {
      const parsed = StoredDraftsSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    }) ?? {}
  );
}

export function saveLocalDraft(draft: EditorDraft): StoredDraft {
  const stored = { savedAt: new Date().toISOString(), draft };
  writeStorage('local', STORAGE_KEY, { ...readLocalDrafts(), [draft.id]: stored });
  return stored;
}

export function nextLocalReference(existing: readonly string[]): string {
  const highest = existing.reduce(
    (max, reference) => Math.max(max, Number(reference.replace(/\D/g, '')) || 0),
    0,
  );
  return `SIM-${String(highest + 1).padStart(3, '0')}`;
}
