import type { ReactNode } from 'react';
import { api } from './api';
import { HealthContext } from './health-context';
import { useApiQuery } from './use-api-query';

/** Loads /api/health once; the shell uses it for the demo banner and connection status. */
export function HealthProvider({ children }: { children: ReactNode }) {
  const health = useApiQuery('health', (signal) => api.health(signal));
  return <HealthContext value={health}>{children}</HealthContext>;
}
