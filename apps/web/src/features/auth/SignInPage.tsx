import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { Wordmark } from '../../app/Wordmark';
import { Button } from '../../components/ui/Button';
import { Field, TextInput } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { InlineSpinner } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { api, toApiRequestError } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { useHealth } from '../../lib/health-context';
import { safeNextPath } from '../../lib/session-context';
import { usePageTitle } from '../../lib/use-page-title';

/**
 * Creator sign-in against the shared Supabase project, through the API Worker. The browser
 * never receives the tokens; they are set as HttpOnly cookies. There is no self-registration:
 * access is granted by NGG administrators.
 */
export function SignInPage() {
  const { t } = useI18n();
  usePageTitle(t('auth.signInTitle'));
  const health = useHealth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiRequestError | null>(null);

  if (health.status === 'loading') {
    return (
      <main className="grid min-h-dvh place-items-center bg-canvas">
        <InlineSpinner label={t('common.loading')} />
      </main>
    );
  }
  // Demo mode has no sign-in.
  if (health.status !== 'success' || health.data.auth !== 'supabase') {
    return <Navigate to="/" replace />;
  }

  const emailError = touched && !email.trim() ? t('auth.required') : undefined;
  const passwordError = touched && !password ? t('auth.required') : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.signIn({ email: email.trim(), password });
      navigate(safeNextPath(params.get('next')), { replace: true });
    } catch (caught) {
      setError(toApiRequestError(caught));
      setPassword('');
      // The error notice explains the failure; field messages return on the next attempt.
      setTouched(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <Wordmark className="mb-6" />
        <section className="rounded-sheet border border-rule bg-sheet p-6 sm:p-8">
          <h1 className="text-xl">{t('auth.signInTitle')}</h1>
          <p className="mt-2 text-sm leading-6 text-ink-muted">{t('auth.signInIntro')}</p>

          {error && (
            <Notice tone="error" className="mt-5">
              {t(`errors.${error.code}`)}
            </Notice>
          )}

          <form className="mt-6 space-y-5" noValidate onSubmit={(event) => void submit(event)}>
            <Field label={t('auth.email')} error={emailError}>
              {({ id, describedBy, invalid }) => (
                <TextInput
                  id={id}
                  type="email"
                  dir="ltr"
                  autoComplete="username"
                  inputMode="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  aria-describedby={describedBy}
                  invalid={invalid}
                />
              )}
            </Field>
            <Field label={t('auth.password')} error={passwordError}>
              {({ id, describedBy, invalid }) => (
                <TextInput
                  id={id}
                  type="password"
                  dir="ltr"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-describedby={describedBy}
                  invalid={invalid}
                />
              )}
            </Field>
            <Button type="submit" variant="primary" className="w-full" loading={submitting}>
              {submitting ? t('auth.submitting') : t('auth.submit')}
            </Button>
          </form>
        </section>
      </div>
    </main>
  );
}
