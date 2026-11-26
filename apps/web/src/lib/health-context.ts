import { createContext, useContext } from 'react';
import type { HealthResponse } from '@ngg/shared';
import type { QueryResult } from './use-api-query';

export const HealthContext = createContext<QueryResult<HealthResponse> | null>(null);

export function useHealth(): QueryResult<HealthResponse> {
  const value = useContext(HealthContext);
  if (!value) throw new Error('useHealth must be used inside <HealthProvider>');
  return value;
}
