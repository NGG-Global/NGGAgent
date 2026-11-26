import { useCallback, useMemo } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { ErrorState, InlineSpinner } from '../components/ui/States';
import { NoAccessPage } from '../features/auth/NoAccessPage';
import { useI18n } from '../i18n/context';
import { api } from '../lib/api';
import { useHealth } from '../lib/health-context';
import { SessionContext } from '../lib/session-context';
import { useApiQuery } from '../lib/use-api-query';

/**
 * Gate for every creator screen. In demo mode it renders the screens directly. In Supabase
 * mode it requires a signed-in user who also has NGG Simulation Studio access: signing in
 * proves identity, the profile and memberships grant access.
 */
export function RequireCreator() {
  const health = useHealth();
  if (health.status === 'loading') return <FullPageStatus label="common.loading" />;
  if (health.status === 'success' && health.data.auth === 'supabase') return <SupabaseGate />;
  // Demo mode, or the API is unreachable (the offline notice explains it).
  return <DemoSession />;
}

function DemoSession() {
  const value = useMemo(() => ({ session: null, signOut: async () => undefined }), []);
  return (
    <SessionContext value={value}>
      <Outlet />
    </SessionContext>
  );
}

function SupabaseGate() {
  const location = useLocation();
  const navigate = useNavigate();
  const session = useApiQuery('session', (signal) => api.getSession(signal));

  const signOut = useCallback(async () => {
    await api.signOut();
    navigate('/sign-in', { replace: true });
  }, [navigate]);

  const value = useMemo(
    () => ({ session: session.status === 'success' ? session.data : null, signOut }),
    [session, signOut],
  );

  if (session.status === 'loading') return <FullPageStatus label="auth.checking" />;
  if (session.status === 'error') {
    if (session.error.code === 'unauthenticated') {
      const next = `${location.pathname}${location.search}`;
      return <Navigate to={`/sign-in?next=${encodeURIComponent(next)}`} replace />;
    }
    if (session.error.code === 'no_app_access') return <NoAccessPage onSignOut={signOut} />;
    return (
      <main className="grid min-h-dvh place-items-center bg-canvas px-4">
        <ErrorState error={session.error} onRetry={session.reload} />
      </main>
    );
  }
  return (
    <SessionContext value={value}>
      <Outlet />
    </SessionContext>
  );
}

function FullPageStatus({ label }: { label: 'common.loading' | 'auth.checking' }) {
  const { t } = useI18n();
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas">
      <InlineSpinner label={t(label)} />
    </main>
  );
}
