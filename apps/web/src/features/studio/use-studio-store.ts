import { useMemo } from 'react';
import { useCreatorSession } from '../../lib/session-context';
import { createBrowserStore, createServerStore } from './store';
import type { StudioStore } from './store';

/** The database for signed-in creators, this browser in demo mode. */
export function useStudioStore(): StudioStore {
  const { session } = useCreatorSession();
  const signedIn = session !== null;
  return useMemo(() => (signedIn ? createServerStore() : createBrowserStore()), [signedIn]);
}

/** Organisations in which the signed-in creator may create simulations. */
export function useEditableOrganizations(): { id: string; name: string }[] {
  const { session } = useCreatorSession();
  return useMemo(
    () =>
      (session?.memberships ?? [])
        .filter((m) => m.role === 'org_admin' || m.role === 'creator')
        .map((m) => ({ id: m.organizationId, name: m.name })),
    [session],
  );
}
