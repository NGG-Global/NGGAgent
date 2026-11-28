import type { StudioSimulationRow } from '@ngg/shared';
import { useApiQuery } from '../../lib/use-api-query';
import type { QueryResult } from '../../lib/use-api-query';
import { useStudioStore } from '../studio/use-studio-store';

/** The register: the database for signed-in creators; examples and browser drafts in demo mode. */
export function useStudioSimulations(): QueryResult<StudioSimulationRow[]> {
  const store = useStudioStore();
  return useApiQuery(`studio-simulations:${store.kind}`, (signal) => store.list(signal));
}
