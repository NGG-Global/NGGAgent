import {
  Archive,
  ArchiveRestore,
  Copy,
  Download,
  ExternalLink,
  Layers,
  Pencil,
  Plus,
  SearchX,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { SimulationStatus, StudioSimulationRow } from '@ngg/shared';
import { Badge, RefCode } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { SearchField } from '../../components/ui/Field';
import { SegmentedControl } from '../../components/ui/Choice';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { ActionMenu } from '../../components/ui/Menu';
import { ConfirmDialog } from '../../components/ui/Overlay';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr, rowLink } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { toApiRequestError } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { usePageTitle } from '../../lib/use-page-title';
import { downloadDefinition } from '../studio/files';
import { useStudioStore } from '../studio/use-studio-store';
import { CreateSimulationDialog } from './CreateSimulationDialog';
import { SimulationStatusBadge } from './SimulationStatusBadge';
import { useStudioSimulations } from './use-studio-simulations';

type Filter = 'all' | SimulationStatus;

export function SimulationsPage() {
  const { t, locale } = useI18n();
  usePageTitle(t('simulations.title'));
  const navigate = useNavigate();
  const toast = useToast();
  const store = useStudioStore();
  const query = useStudioSimulations();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [archiveTarget, setArchiveTarget] = useState<StudioSimulationRow | null>(null);
  const creating = searchParams.get('new') === '1';
  const setCreating = (open: boolean) =>
    setSearchParams(
      (params) => {
        if (open) params.set('new', '1');
        else params.delete('new');
        return params;
      },
      { replace: true },
    );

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

  const fail = (caught: unknown) =>
    toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });

  async function duplicate(row: StudioSimulationRow) {
    try {
      const copy = await store.duplicate(
        row.id,
        t('editor.actions.copyName', { name: row.title || t('editor.untitled') }).slice(0, 160),
      );
      toast({ title: t('editor.actions.duplicated') });
      navigate(`/simulations/${copy.simulation.id}/edit`);
    } catch (caught) {
      fail(caught);
    }
  }

  async function exportRow(row: StudioSimulationRow) {
    try {
      const detail = await store.get(row.id);
      downloadDefinition(detail.definition, row.reference);
      toast({ title: t('editor.actions.exported') });
    } catch (caught) {
      fail(caught);
    }
  }

  async function setStatus(row: StudioSimulationRow, status: 'archived' | 'draft') {
    try {
      await store.setStatus(row.id, status);
      toast({
        title: t(status === 'archived' ? 'editor.actions.archived' : 'editor.actions.restored'),
      });
      query.reload();
    } catch (caught) {
      fail(caught);
    }
  }

  const newButton = (
    <Button variant="primary" onClick={() => setCreating(true)}>
      <Plus aria-hidden="true" className="size-4" />
      {t('simulations.new')}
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
              {visible.map((row) => {
                const title = row.title || t('editor.untitled');
                const meta =
                  row.maxTurns !== null
                    ? t('simulations.meta', { turns: row.maxTurns, criteria: row.criteriaCount })
                    : t('simulations.metaUnset');
                return (
                  <Tr key={row.id}>
                    <Td className="align-top">
                      <RefCode>{row.reference}</RefCode>
                    </Td>
                    <Td className="min-w-40 align-top sm:min-w-56">
                      <Link to={`/simulations/${row.id}/edit`} className={rowLink}>
                        {title}
                      </Link>
                      <p className="text-meta text-ink-subtle">
                        {row.clientName && <span className="lg:hidden">{row.clientName} · </span>}
                        {meta}
                      </p>
                    </Td>
                    <Td className="hidden align-top text-ink-muted lg:table-cell">
                      {row.clientName || row.organizationName || '—'}
                    </Td>
                    <Td className="hidden align-top text-ink-muted xl:table-cell">
                      {t(`categories.${row.category}`)}
                    </Td>
                    <Td className="align-top">
                      <div className="flex flex-col items-start gap-1">
                        <SimulationStatusBadge status={row.status} />
                        {row.source !== 'database' && (
                          <Badge
                            tone={row.source === 'browser' ? 'warning' : 'info'}
                            dot={false}
                            className="h-5 text-[11px]"
                          >
                            {t(`simulations.sources.${row.source}`)}
                          </Badge>
                        )}
                      </div>
                    </Td>
                    <Td className="hidden whitespace-nowrap align-top text-ink-muted tabular-nums md:table-cell">
                      {formatDate(row.updatedAt, locale)}
                    </Td>
                    <Td className="align-top">
                      <ActionMenu
                        label={t('simulations.actions.label', { title })}
                        actions={[
                          {
                            label: t(
                              row.canEdit ? 'simulations.actions.edit' : 'simulations.actions.open',
                            ),
                            icon: <Pencil />,
                            onSelect: () => navigate(`/simulations/${row.id}/edit`),
                          },
                          {
                            label: t('simulations.actions.duplicate'),
                            icon: <Copy />,
                            onSelect: () => void duplicate(row),
                          },
                          {
                            label: t('simulations.actions.export'),
                            icon: <Download />,
                            onSelect: () => void exportRow(row),
                          },
                          {
                            label: t('simulations.actions.preview'),
                            icon: <ExternalLink />,
                            disabled: row.status !== 'published' || row.source !== 'example',
                            hint:
                              row.status !== 'published'
                                ? t('simulations.actions.previewUnavailable')
                                : undefined,
                            onSelect: () => window.open(`/p/${row.id}`, '_blank', 'noopener'),
                          },
                          ...(row.source === 'example' || row.status === 'published'
                            ? []
                            : [
                                row.status === 'archived'
                                  ? {
                                      label: t('simulations.actions.restore'),
                                      icon: <ArchiveRestore />,
                                      onSelect: () => void setStatus(row, 'draft'),
                                    }
                                  : {
                                      label: t('simulations.actions.archive'),
                                      icon: <Archive />,
                                      disabled: !row.canEdit,
                                      hint: row.canEdit
                                        ? undefined
                                        : t('simulations.actions.readOnly'),
                                      onSelect: () => setArchiveTarget(row),
                                    },
                              ]),
                        ]}
                      />
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Sheet>

      {creating && (
        <CreateSimulationDialog
          open={creating}
          onOpenChange={setCreating}
          store={store}
          onCreated={(id) => {
            toast({ title: t('simulations.create.created') });
            navigate(`/simulations/${id}/edit`);
          }}
        />
      )}
      <ConfirmDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
        title={t('editor.actions.archiveTitle')}
        description={t('editor.actions.archiveBody')}
        confirmLabel={t('editor.actions.archiveConfirm')}
        onConfirm={() => {
          const target = archiveTarget;
          setArchiveTarget(null);
          if (target) void setStatus(target, 'archived');
        }}
      />
    </>
  );
}
