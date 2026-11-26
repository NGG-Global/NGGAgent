import { useRouteError } from 'react-router';
import { useEffect } from 'react';
import { Button } from '../../components/ui/Button';
import { useI18n } from '../../i18n/context';

/** Last-resort boundary for errors thrown while rendering a route. */
export function RouteErrorPage() {
  const { t } = useI18n();
  const error = useRouteError();

  useEffect(() => {
    console.error('Route error', error);
  }, [error]);

  return (
    <main className="mx-auto max-w-xl px-6 py-16 text-center">
      <h1 className="mb-2 text-2xl font-bold">{t('routeError.title')}</h1>
      <p className="mb-6 text-slate-600">{t('routeError.body')}</p>
      <Button onClick={() => window.location.reload()}>{t('routeError.reload')}</Button>
    </main>
  );
}
