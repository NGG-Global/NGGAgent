import { Clock, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { PageHeader } from '../../components/ui/PageHeader';
import { Spinner } from '../../components/ui/Spinner';
import { useI18n } from '../../i18n/context';
import { api } from '../../lib/api';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';

export function SimulationsPage() {
  const { t } = useI18n();
  usePageTitle(t('simulations.title'));
  const query = useApiQuery('demo-simulations', (signal) => api.listDemoSimulations(signal));

  return (
    <>
      <PageHeader
        title={t('simulations.title')}
        description={t('simulations.intro')}
        actions={
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <Button variant="secondary" disabled aria-describedby="create-unavailable">
              <Plus aria-hidden="true" className="size-4" />
              {t('simulations.create')}
            </Button>
            <span id="create-unavailable" className="text-xs text-slate-500">
              {t('simulations.createUnavailable')}
            </span>
          </div>
        }
      />

      {query.status === 'loading' && <Spinner label={t('common.loading')} />}
      {query.status === 'error' && <ErrorAlert error={query.error} onRetry={query.reload} />}
      {query.status === 'success' &&
        (query.data.length === 0 ? (
          <p className="text-slate-600">{t('simulations.empty')}</p>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {query.data.map((simulation) => (
              <li key={simulation.id}>
                <Card className="flex h-full flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="brand">{t(`categories.${simulation.category}`)}</Badge>
                    <Badge tone="warning">{t('availability.demo')}</Badge>
                  </div>
                  <h2 className="text-lg font-semibold">{simulation.title}</h2>
                  <p className="flex-1 text-sm leading-relaxed text-slate-600">
                    {simulation.summary}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
                      <Clock aria-hidden="true" className="size-4" />
                      {t('simulations.duration', {
                        minutes: t('common.minutes', { count: simulation.estimatedMinutes }),
                      })}
                    </span>
                    <Button asChild size="sm">
                      <Link to={`/simulations/${simulation.id}/play`}>
                        {t('simulations.start')}
                      </Link>
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        ))}
    </>
  );
}
