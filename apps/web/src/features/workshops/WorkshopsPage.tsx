import { CalendarClock, Plus, ServerOff } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr, rowLink } from '../../components/ui/Table';
import { useI18n } from '../../i18n/context';
import { workshopApi } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useCreatorSession } from '../../lib/session-context';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';
import { STATUS_TONE } from './labels';
import { SampleWorkshopsPage } from './SampleWorkshopsPage';

/** Workshops: the real register for signed-in creators; labelled samples in demo mode. */
export function WorkshopsPage() {
  const { session } = useCreatorSession();
  return session ? <WorkshopRegister /> : <SampleWorkshopsPage />;
}

function WorkshopRegister() {
  const { t, locale } = useI18n();
  usePageTitle(t('workshops.title'));
  const query = useApiQuery('workshops', (signal) => workshopApi.list(signal));
  const workshops = query.status === 'success' ? query.data.workshops : [];

  return (
    <>
      <PageHeader
        title={t('workshops.title')}
        description={t('workshops.liveDescription')}
        actions={
          <Button asChild variant="primary">
            <Link to="/workshops/new">
              <Plus aria-hidden="true" className="size-4" />
              {t('workshops.new')}
            </Link>
          </Button>
        }
      />
      <Sheet title={t('workshops.register')}>
        {query.status === 'loading' && <SkeletonRows rows={4} label={t('common.loading')} />}
        {query.status === 'error' &&
          (query.error.code === 'not_implemented' ? (
            <EmptyState
              icon={ServerOff}
              title={t('workshops.unavailableTitle')}
              description={t('workshops.unavailableBody')}
            />
          ) : (
            <div className="p-4">
              <ErrorState error={query.error} onRetry={query.reload} />
            </div>
          ))}
        {query.status === 'success' && workshops.length === 0 && (
          <EmptyState
            icon={CalendarClock}
            title={t('workshops.liveEmptyTitle')}
            description={t('workshops.liveEmptyBody')}
          />
        )}
        {workshops.length > 0 && (
          <Table label={t('workshops.register')}>
            <THead>
              <Th>{t('workshops.columns.name')}</Th>
              <Th className="hidden md:table-cell">{t('workshops.columns.simulation')}</Th>
              <Th>{t('workshops.columns.when')}</Th>
              <Th className="hidden sm:table-cell">{t('workshops.columns.participants')}</Th>
              <Th>{t('workshops.columns.status')}</Th>
            </THead>
            <tbody>
              {workshops.map((workshop) => (
                <Tr key={workshop.id}>
                  <Td className="font-medium">
                    <Link to={`/workshops/${workshop.id}`} className={rowLink}>
                      {workshop.name}
                    </Link>
                  </Td>
                  <Td className="hidden text-ink-muted md:table-cell">
                    {workshop.simulationTitle} ·{' '}
                    {t('workshops.versionShort', { version: workshop.version })}
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums text-ink-muted">
                    {formatDateTime(workshop.startsAt, locale)}
                  </Td>
                  <Td className="hidden tabular-nums text-ink-muted sm:table-cell">
                    {t('workshops.participantsValue', {
                      expected: workshop.expectedParticipants,
                      simultaneous: workshop.maxSimultaneous,
                    })}
                  </Td>
                  <Td>
                    <Badge tone={STATUS_TONE[workshop.status]} dot>
                      {t(`workshops.status.${workshop.status}`)}
                    </Badge>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Sheet>
    </>
  );
}
