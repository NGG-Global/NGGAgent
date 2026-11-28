import { BadgeCheck, MessagesSquare, ServerOff } from 'lucide-react';
import { Link, useParams } from 'react-router';
import type { SessionResult } from '@ngg/shared';
import { SummaryStrip } from '../../components/charts/SummaryStrip';
import { Badge } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { BackLink, PageHeader, Sheet } from '../../components/ui/Layout';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr, rowLink } from '../../components/ui/Table';
import { useI18n } from '../../i18n/context';
import { studioApi } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';

const remote = studioApi('/api/studio');

const STATUS_TONE: Record<SessionResult['status'], Tone> = {
  active: 'info',
  ended: 'neutral',
  expired: 'neutral',
};

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

/** The result of one session in the register: score, "not enough information" or none. */
function ResultCell({ result }: { result: SessionResult }) {
  const { t } = useI18n();
  const { evaluation } = result;
  if (evaluation.status === 'none') {
    return <span className="text-ink-subtle">{t('results.result.none')}</span>;
  }
  if (evaluation.overallStatus === 'insufficient_evidence') {
    return <span className="text-ink-muted">{t('results.result.insufficient')}</span>;
  }
  if (evaluation.mode === 'qualitative' || evaluation.score === null) {
    return <span className="text-ink-muted">{t('results.result.qualitative')}</span>;
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-semibold tabular-nums">{evaluation.score}</span>
      {evaluation.passed !== null && (
        <Badge tone={evaluation.passed ? 'success' : 'warning'}>
          {evaluation.passed ? t('results.result.passed') : t('results.result.notPassed')}
        </Badge>
      )}
    </span>
  );
}

/**
 * Participant results of one simulation (Phase 8): every session in its published versions,
 * with the feedback result and whether a person reviewed it. Creators and organisation
 * administrators only; the scores are for learning and development, not personnel decisions.
 */
export function ResultsPage() {
  const { t, locale } = useI18n();
  const { simulationId = '' } = useParams();
  usePageTitle(t('results.title'));
  const query = useApiQuery(`results:${simulationId}`, (signal) =>
    remote.results(simulationId, signal),
  );

  const sessions = query.status === 'success' ? query.data.sessions : [];
  const evaluated = sessions.filter((s) => s.evaluation.status === 'ready');
  const scores = evaluated.flatMap((s) =>
    s.evaluation.score !== null && s.evaluation.overallStatus === 'assessed'
      ? [s.evaluation.score]
      : [],
  );
  const middle = median(scores);
  const unavailable = query.status === 'error' && query.error.code === 'not_implemented';

  return (
    <>
      <BackLink to={`/simulations/${simulationId}/edit`} className="-ms-2 mb-2">
        {t('results.back')}
      </BackLink>
      <PageHeader title={t('results.title')} description={t('results.description')} />

      {unavailable ? (
        <Sheet>
          <EmptyState
            icon={ServerOff}
            title={t('results.unavailableTitle')}
            description={t('results.unavailableBody')}
          />
        </Sheet>
      ) : (
        <div className="space-y-6">
          {query.status === 'success' && sessions.length > 0 && (
            <div className="border-y border-rule py-4">
              <SummaryStrip
                label={t('results.title')}
                figures={[
                  { label: t('results.summary.sessions'), value: String(sessions.length) },
                  { label: t('results.summary.evaluated'), value: String(evaluated.length) },
                  {
                    label: t('results.summary.reviewed'),
                    value: String(sessions.filter((s) => s.evaluation.reviewRevision > 0).length),
                  },
                  {
                    label: t('results.summary.median'),
                    value: middle === null ? '—' : String(middle),
                  },
                ]}
              />
            </div>
          )}

          <Sheet title={t('results.title')}>
            {query.status === 'loading' && <SkeletonRows rows={4} label={t('common.loading')} />}
            {query.status === 'error' && (
              <div className="p-4">
                <ErrorState error={query.error} onRetry={query.reload} />
              </div>
            )}
            {query.status === 'success' && sessions.length === 0 && (
              <EmptyState
                icon={MessagesSquare}
                title={t('results.emptyTitle')}
                description={t('results.emptyBody')}
              />
            )}
            {sessions.length > 0 && (
              <Table label={t('results.title')}>
                <THead>
                  <Th>{t('results.columns.started')}</Th>
                  <Th>{t('results.columns.participant')}</Th>
                  <Th className="hidden md:table-cell">{t('results.columns.version')}</Th>
                  <Th className="hidden sm:table-cell">{t('results.columns.status')}</Th>
                  <Th className="hidden md:table-cell">{t('results.columns.turns')}</Th>
                  <Th>{t('results.columns.result')}</Th>
                </THead>
                <tbody>
                  {sessions.map((session) => (
                    <Tr key={session.sessionId}>
                      <Td className="whitespace-nowrap tabular-nums">
                        <Link to={`/results/${session.sessionId}`} className={rowLink}>
                          {formatDateTime(session.startedAt, locale)}
                        </Link>
                      </Td>
                      <Td className="text-ink-muted">
                        {session.transcriptRemoved
                          ? t('results.removed')
                          : (session.participant ?? t('results.anonymous'))}
                      </Td>
                      <Td className="hidden tabular-nums text-ink-muted md:table-cell">
                        {session.version}
                      </Td>
                      <Td className="hidden sm:table-cell">
                        <Badge tone={STATUS_TONE[session.status]}>
                          {t(`results.status.${session.status}`)}
                        </Badge>
                      </Td>
                      <Td className="hidden tabular-nums text-ink-muted md:table-cell">
                        {session.learnerTurns}
                      </Td>
                      <Td>
                        <span className="flex flex-wrap items-center gap-2">
                          <ResultCell result={session} />
                          {session.evaluation.reviewRevision > 0 && (
                            <span className="inline-flex items-center gap-1 text-meta text-ink-muted">
                              <BadgeCheck aria-hidden="true" className="size-3.5 text-plum-500" />
                              {t('results.reviewed')}
                            </span>
                          )}
                        </span>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
            {query.status === 'success' && (
              <p className="border-t border-rule px-4 py-3 text-meta text-ink-muted">
                {query.data.truncated && `${t('results.truncated', { count: sessions.length })} `}
                {t('results.disclaimer')}
              </p>
            )}
          </Sheet>
        </div>
      )}
    </>
  );
}
