import { useMemo } from 'react';
import type { StudioSimulationSummary } from '@ngg/shared';
import { api } from '../../lib/api';
import { useApiQuery } from '../../lib/use-api-query';
import type { QueryResult } from '../../lib/use-api-query';
import { readLocalDrafts } from '../editor/draft-model';
import type { StoredDraft } from '../editor/draft-model';

export interface StudioRow extends StudioSimulationSummary {
  /** True when the row reflects a draft saved in this browser (demo storage). */
  local: boolean;
}

function rowFromDraft({ draft, savedAt }: StoredDraft): StudioRow {
  return {
    id: draft.id,
    reference: draft.reference,
    version: draft.version,
    status: draft.status,
    category: draft.category,
    locale: draft.locale,
    title: draft.title,
    summary: draft.summary,
    estimatedMinutes: Number(draft.estimatedMinutes) || 0,
    clientName: draft.clientName,
    updatedAt: savedAt,
    maxTurns: Number(draft.scenario.maxTurns) || 0,
    criteriaCount: draft.rubric.criteria.length,
    dataClassification: draft.dataClassification,
    local: true,
  };
}

/** Server simulations merged with drafts saved in this browser, newest first. */
export function useStudioSimulations(): QueryResult<StudioRow[]> {
  const query = useApiQuery('studio-simulations', (signal) => api.listStudioSimulations(signal));
  const merged = useMemo(() => {
    if (query.status !== 'success') return null;
    const local = readLocalDrafts();
    const rows = new Map<string, StudioRow>(
      query.data.map((row) => [row.id, { ...row, local: false }]),
    );
    for (const stored of Object.values(local)) rows.set(stored.draft.id, rowFromDraft(stored));
    return [...rows.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [query]);

  if (query.status !== 'success' || merged === null) return query as QueryResult<StudioRow[]>;
  return { status: 'success', data: merged, reload: query.reload };
}
