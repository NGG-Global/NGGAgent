import { Copy, ExternalLink, Layers, Pencil, Plus, SearchX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { SimulationStatus } from '@ngg/shared';
import { Badge, RefCode } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { SearchField } from '../../components/ui/Field';
import { SegmentedControl } from '../../components/ui/Choice';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { ActionMenu } from '../../components/ui/Menu';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr, rowLink } from '../../components/ui/Table';
import { useI18n } from '../../i18n/context';
import { formatDate } from '../../lib/format';
import { usePageTitle } from '../../lib/use-page-title';
import { SimulationStatusBadge } from './SimulationStatusBadge';
import { useStudioSimulations } from './use-studio-simulations';

type Filter = 'all' | SimulationStatus;

export function SimulationsPage() {
  const { t, locale } = useI18n();
  usePageTitle(t('simulations.title'));
  const navigate = useNavigate();
  const query = useStudioSimulations();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  const rows = useMemo(() => (query.status === 'success' ? query.data : []), [query]);
  const counts = useMemo(() => {
    const byStatus = { all: rows.length, draft: 0, published: 0, archived: 0 };
    for (const row of rows) byStatus[row.status] += 1;
    return byStatus;
  }, [rows]);
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter(
      (row) =>
        (filter === 'all' || row.status === filter) &&
        (needle === '' ||
          [row.title, row.reference, row.clientName].some((value) =>
            value.toLowerCase().includes(needle),
          )),
    );
  }, [rows, filter, search]);

  const newButton = (
    <Button asChild variant="primary">
      <Link to="/simulations/new">
        <Plus aria-hidden="true" className="size-4" />
        {t('simulations.new')}
      </Link>
    </Button>
  );

  return (
    <>
      <PageHeader
        title={t('simulations.title')}
        description={t('simulations.description')}
        actions={newButton}
      />

      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedControl<Filter>
          legend={t('simulations.filterLabel')}
          value={filter}
          onChange={setFilter}
          options={(['all', 'draft', 'published', 'archived'] as const).map((value) => ({
            value,
            label: t(`simulations.filters.${value}`),
            count: counts[value],
          }))}
        />
        <SearchField
          className="sm:w-72"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('simulations.search')}
          aria-label={t('simulations.search')}
        />
      </div>

      <Sheet>
        {query.status === 'loading' && <SkeletonRows rows={5} label={t('common.loading')} />}
        {query.status === 'error' && <ErrorState error={query.error} onRetry={query.reload} />}
        {query.status === 'success' && rows.length === 0 && (
          <EmptyState
            icon={Layers}
            title={t('simulations.emptyTitle')}
            description={t('simulations.emptyDescription')}
            action={newButton}
          />
        )}
        {query.status === 'success' && rows.length > 0 && visible.length === 0 && (
          <EmptyState
            icon={SearchX}
            title={t('simulations.noMatchTitle')}
            description={t('simulations.noMatchDescription')}
            action={
              <Button
                size="sm"
                onClick={() => {
                  setFilter('all');
                  setSearch('');
                }}
              >
                {t('simulations.clear')}
              </Button>
            }
          />
        )}
        {visible.length > 0 && (
          <Table label={t('simulations.register')}>
            <THead>
              <Th className="w-20">{t('columns.reference')}</Th>
              <Th>{t('columns.title')}</Th>
              <Th className="hidden lg:table-cell">{t('columns.client')}</Th>
              <Th className="hidden xl:table-cell">{t('columns.category')}</Th>
              <Th>{t('columns.status')}</Th>
              <Th className="hidden md:table-cell">{t('columns.updated')}</Th>
              <Th className="w-12">
                <span className="sr-only">{t('columns.actions')}</span>
              </Th>
            </THead>
            <tbody>
              {visible.map((row) => (
                <Tr key={row.id}>
                  <Td className="align-top">
                    <RefCode>{row.reference}</RefCode>
                    <p className="text-meta text-ink-subtle tabular-nums">v{row.version}</p>
                  </Td>
                  <Td className="min-w-40 align-top sm:min-w-56">
                    <Link to={`/simulations/${row.id}/edit`} className={rowLink}>
                      {row.title || t('editor.newTitle')}
                    </Link>
                    <p className="text-meta text-ink-subtle">
                      <span className="lg:hidden">{row.clientName} · </span>
                      {t('simulations.meta', { turns: row.maxTurns, criteria: row.criteriaCount })}
                    </p>
                  </Td>
                  <Td className="hidden align-top text-ink-muted lg:table-cell">
                    {row.clientName}
                  </Td>
                  <Td className="hidden align-top text-ink-muted xl:table-cell">
                    {t(`categories.${row.category}`)}
                  </Td>
                  <Td className="align-top">
                    <div className="flex flex-col items-start gap-1">
                      <SimulationStatusBadge status={row.status} />
                      {row.local && (
                        <Badge tone="warning" dot={false} className="h-5 text-[11px]">
                          {t('simulations.localDraft')}
                        </Badge>
                      )}
                    </div>
                  </Td>
                  <Td className="hidden whitespace-nowrap align-top text-ink-muted tabular-nums md:table-cell">
                    {formatDate(row.updatedAt, locale)}
                  </Td>
                  <Td className="align-top">
                    <ActionMenu
                      label={t('simulations.actions.label', {
                        title: row.title || t('editor.newTitle'),
                      })}
                      actions={[
                        {
                          label: t('simulations.actions.edit'),
                          icon: <Pencil />,
                          onSelect: () => navigate(`/simulations/${row.id}/edit`),
                        },
                        {
                          label: t('simulations.actions.preview'),
                          icon: <ExternalLink />,
                          disabled: row.status !== 'published' || row.local,
                          hint:
                            row.status !== 'published'
                              ? t('simulations.actions.previewUnavailable')
                              : undefined,
                          onSelect: () => window.open(`/p/${row.id}`, '_blank', 'noopener'),
                        },
                        {
                          label: t('simulations.actions.duplicate'),
                          icon: <Copy />,
                          disabled: true,
                          hint: t('simulations.actions.duplicateUnavailable'),
                          onSelect: () => undefined,
                        },
                      ]}
                    />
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
