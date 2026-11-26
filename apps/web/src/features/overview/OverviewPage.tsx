import { ArrowLeft, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { SampleTag, RefCode } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr, rowLink } from '../../components/ui/Table';
import { useI18n } from '../../i18n/context';
import { formatDate, formatDateTime } from '../../lib/format';
import { useHealth } from '../../lib/health-context';
import { usePageTitle } from '../../lib/use-page-title';
import { SAMPLE_WORKSHOPS } from '../../sample-data';
import { SimulationStatusBadge } from '../simulations/SimulationStatusBadge';
import { useStudioSimulations } from '../simulations/use-studio-simulations';

function SectionLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 text-meta font-medium text-accent hover:underline"
    >
      {children}
      <ArrowLeft aria-hidden="true" className="size-3.5 ltr:rotate-180" />
    </Link>
  );
}

export function OverviewPage() {
  const { t, locale } = useI18n();
  usePageTitle(t('overview.title'));
  const simulations = useStudioSimulations();
  const health = useHealth();

  const drafts =
    simulations.status === 'success'
      ? simulations.data.filter((row) => row.status === 'draft')
      : [];
  const upcoming = SAMPLE_WORKSHOPS.filter((workshop) => workshop.status !== 'completed').slice(
    0,
    3,
  );
  const providers = health.status === 'success' ? health.data.providers : [];

  return (
    <>
      <PageHeader
        title={t('overview.title')}
        description={t('overview.description')}
        actions={
          <Button asChild variant="primary">
            <Link to="/simulations/new">
              <Plus aria-hidden="true" className="size-4" />
              {t('overview.newSimulation')}
            </Link>
          </Button>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] [&>*]:min-w-0">
        <Sheet
          title={t('overview.recentTitle')}
          actions={<SectionLink to="/simulations">{t('overview.viewAll')}</SectionLink>}
        >
          {simulations.status === 'loading' && <SkeletonRows label={t('common.loading')} />}
          {simulations.status === 'error' && (
            <ErrorState error={simulations.error} onRetry={simulations.reload} />
          )}
          {simulations.status === 'success' && (
            <Table label={t('overview.recentTitle')}>
              <THead>
                <Th className="hidden w-20 sm:table-cell">{t('columns.reference')}</Th>
                <Th>{t('columns.title')}</Th>
                <Th>{t('columns.status')}</Th>
                <Th className="hidden md:table-cell">{t('columns.updated')}</Th>
              </THead>
              <tbody>
                {simulations.data.slice(0, 6).map((row) => (
                  <Tr key={row.id}>
                    <Td className="hidden sm:table-cell">
                      <RefCode>{row.reference}</RefCode>
                    </Td>
                    <Td className="min-w-0 sm:min-w-48">
                      <Link to={`/simulations/${row.id}/edit`} className={rowLink}>
                        {row.title || t('editor.newTitle')}
                      </Link>
                      <p className="text-meta text-ink-subtle">
                        <span className="sm:hidden">
                          <RefCode>{row.reference}</RefCode> ·{' '}
                        </span>
                        {row.clientName}
                      </p>
                    </Td>
                    <Td>
                      <SimulationStatusBadge status={row.status} />
                    </Td>
                    <Td className="hidden whitespace-nowrap text-ink-muted tabular-nums md:table-cell">
                      {formatDate(row.updatedAt, locale)}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Sheet>

        <Sheet as="aside" title={t('overview.attentionTitle')} bodyClassName="divide-y divide-rule">
          <section aria-labelledby="attention-drafts" className="px-4 py-3.5">
            <h3 id="attention-drafts" className="mb-2 text-meta font-semibold text-ink-muted">
              {t('overview.draftsTitle')}
            </h3>
            {drafts.length === 0 ? (
              <p className="text-sm text-ink-muted">{t('overview.noDrafts')}</p>
            ) : (
              <ul className="space-y-2">
                {drafts.map((draft) => (
                  <li key={draft.id} className="flex items-baseline justify-between gap-3">
                    <Link
                      to={`/simulations/${draft.id}/edit`}
                      className="min-w-0 truncate text-sm font-medium hover:text-accent"
                    >
                      {draft.title || t('editor.newTitle')}
                    </Link>
                    <RefCode className="text-meta">{draft.reference}</RefCode>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="attention-workshops" className="px-4 py-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 id="attention-workshops" className="text-meta font-semibold text-ink-muted">
                {t('overview.workshopsTitle')}
              </h3>
              <SampleTag />
            </div>
            <ul className="space-y-2.5">
              {upcoming.map((workshop) => (
                <li key={workshop.id} className="text-sm">
                  <p className="font-medium">{workshop.name}</p>
                  <p className="text-meta text-ink-muted">
                    <span className="tabular-nums">
                      {formatDateTime(workshop.startsAt, locale)}
                    </span>{' '}
                    ·{' '}
                    {t('workshops.capacity', {
                      enrolled: workshop.enrolled,
                      capacity: workshop.capacity,
                    })}
                  </p>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <SectionLink to="/workshops">{t('overview.allWorkshops')}</SectionLink>
            </div>
          </section>

          <section aria-labelledby="attention-service" className="px-4 py-3.5">
            <h3 id="attention-service" className="mb-2 text-meta font-semibold text-ink-muted">
              {t('overview.serviceTitle')}
            </h3>
            {health.status === 'success' && (
              <>
                <p className="text-sm">
                  {t('overview.serviceProviders', {
                    active: providers.filter((provider) => provider.enabled).length,
                    total: providers.length,
                  })}
                </p>
                {health.data.mode === 'demo' && (
                  <p className="mt-1 text-meta text-ink-muted">{t('overview.serviceDemo')}</p>
                )}
              </>
            )}
            {health.status === 'error' && <p className="text-sm text-danger">{t('api.offline')}</p>}
            <div className="mt-3">
              <SectionLink to="/providers">{t('overview.manageProviders')}</SectionLink>
            </div>
          </section>
        </Sheet>
      </div>
    </>
  );
}
