import { Navigate, useParams } from 'react-router';

/** Phase 1 participant links (/simulations/:id/play) now live under /p/:id. */
export function LegacyPlayRedirect() {
  const { simulationId = '' } = useParams();
  return <Navigate to={`/p/${encodeURIComponent(simulationId)}`} replace />;
}
