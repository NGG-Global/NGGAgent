import { createContext, useContext } from 'react';
import type { SessionResponse } from '@ngg/shared';

/**
 * The signed-in creator in Supabase mode, or null in demo mode (no sign-in).
 * Provided by RequireCreator around every creator screen.
 */
export const SessionContext = createContext<{
  session: SessionResponse | null;
  signOut: () => Promise<void>;
} | null>(null);

export function useCreatorSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useCreatorSession must be used inside <RequireCreator>');
  return value;
}

/** Only same-site paths are accepted as a destination after sign-in. */
export function safeNextPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/sign-in')) {
    return '/';
  }
  return value;
}
