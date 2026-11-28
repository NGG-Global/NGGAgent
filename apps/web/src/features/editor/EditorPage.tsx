import {
  Archive,
  ArchiveRestore,
  ChartColumn,
  Copy,
  Download,
  FileQuestion,
  Send,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { definitionIssues } from '@ngg/shared';
import type {
  DefinitionIssue,
  SimulationDefinition,
  StudioSimulationDetail,
  StudioSimulationRow,
} from '@ngg/shared';
import { DemoBar } from '../../app/DemoBar';
import { SkipLink } from '../../app/SkipLink';
import { Badge, RefCode, SampleTag } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { BackLink } from '../../components/ui/Layout';
import { ActionMenu } from '../../components/ui/Menu';
import { Notice } from '../../components/ui/Notice';
import { ConfirmDialog } from '../../components/ui/Overlay';
import { PublishDialog } from './PublishDialog';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { TabList, TabPanel, TabsRoot } from '../../components/ui/Tabs';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { toApiRequestError } from '../../lib/api';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';
import { SimulationStatusBadge } from '../simulations/SimulationStatusBadge';
import { downloadDefinition } from '../studio/files';
import type { StudioStore } from '../studio/store';
import { useStudioStore } from '../studio/use-studio-store';
import { CharacterSection, GeneralSection, ScenarioSection } from './ContentSections';
import { EditorContext } from './editor-context';
import type { EditorContextValue } from './editor-context';
import {
  AdvancedSection,
  BehaviorSection,
  EvaluationSection,
  KnowledgeSection,
} from './LogicSections';
import { EDITOR_TABS, fieldId, produce } from './model';
import type { EditorTab } from './model';
import { PreviewPanel } from './PreviewPanel';
import { useUnsavedGuard } from './use-unsaved-guard';

/** Wait after the last change before saving, and between retries after a failure. */
const AUTOSAVE_DELAY_MS = 1500;
const RETRY_DELAY_MS = 8000;

type SaveState = 'idle' | 'saving' | 'error' | 'offline' | 'conflict';

export function EditorPage() {
  const { simulationId = '' } = useParams();
  const { t } = useI18n();
  const store = useStudioStore();
  const [generation, setGeneration] = useState(0);
  const detail = useApiQuery(`studio:${store.kind}:${simulationId}:${generation}`, (signal) =>
    store.get(simulationId, signal),
  );

  if (detail.status === 'loading') return <EditorSkeleton />;
  if (detail.status === 'error') {
    const missing = detail.error.code === 'not_found' || detail.error.code === 'forbidden';
    return (
      <EditorFrame title={t('editor.notFoundTitle')}>
        {missing ? (
          <EmptyState
            icon={FileQuestion}
            title={t('editor.notFoundTitle')}
            description={t('editor.notFoundDescription')}
          />
        ) : (
          <ErrorState error={detail.error} onRetry={detail.reload} />
        )}
      </EditorFrame>
    );
  }
  return (
    <EditorForm
      key={`${simulationId}:${generation}`}
      initial={detail.data}
      store={store}
      onReload={() => setGeneration((n) => n + 1)}
    />
  );
}

function EditorFrame({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useI18n();
  usePageTitle(title);
  return (
    <div className="min-h-dvh bg-canvas">
      <SkipLink />
      <header className="border-b border-rule bg-sheet px-4 py-2 sm:px-6">
        <BackLink to="/simulations">{t('editor.back')}</BackLink>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-8 focus:outline-none">
        {children}
      </main>
    </div>
  );
}

function EditorSkeleton() {
  const { t } = useI18n();
  return (
    <EditorFrame title={t('common.loading')}>
      <div role="status" aria-label={t('common.loading')} className="space-y-4">
        <Skeleton className="h-7 w-1/2" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </EditorFrame>
  );
}

const RETRYABLE = new Set([
  'network_error',
  'database_unavailable',
  'rate_limited',
  'internal_error',
]);

function EditorForm({
  initial,
  store,
  onReload,
}: {
  initial: StudioSimulationDetail;
  store: StudioStore;
  onReload: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [row, setRow] = useState<StudioSimulationRow>(initial.simulation);
  const [definition, setDefinition] = useState<SimulationDefinition>(initial.definition);
  const [saved, setSaved] = useState(() => JSON.stringify(initial.definition));
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [retryTick, setRetryTick] = useState(0);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const revision = useRef(initial.simulation.revision);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const latest = useRef(definition);
  useEffect(() => {
    latest.current = definition;
  }, [definition]);

  const readOnly = !row.canEdit;
  const json = JSON.stringify(definition);
  const dirty = !readOnly && json !== saved;

  const requestedTab = searchParams.get('tab') as EditorTab | null;
  const tab: EditorTab =
    requestedTab && EDITOR_TABS.includes(requestedTab) ? requestedTab : 'general';
  const setTab = useCallback(
    (next: EditorTab) => {
      if (next === 'preview') setShowAll(true);
      setSearchParams(
        (params) => {
          params.set('tab', next);
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const issues = useMemo(() => definitionIssues(definition), [definition]);
  const issueByPath = useMemo(() => new Map(issues.map((issue) => [issue.path, issue])), [issues]);
  const title = definition.general.name.trim() || t('editor.untitled');
  usePageTitle(title);

  /** Saves the current definition once; resolves to true when everything is saved. */
  const saveNow = useCallback((): Promise<boolean> => {
    if (inFlight.current) return inFlight.current;
    const snapshot = latest.current;
    const snapshotJson = JSON.stringify(snapshot);
    const run = (async () => {
      setSaveState('saving');
      try {
        const result = await store.save(row.id, snapshot, revision.current);
        revision.current = result.revision;
        setSaved(snapshotJson);
        setRow((current) => ({
          ...current,
          revision: result.revision,
          updatedAt: result.updatedAt,
        }));
        if (result.droppedKnowledge.length > 0) {
          const dropped = new Set(result.droppedKnowledge);
          setDefinition((current) =>
            produce(current, (d) => {
              d.knowledge.character = d.knowledge.character.filter((id) => !dropped.has(id));
              d.knowledge.evaluator = d.knowledge.evaluator.filter((id) => !dropped.has(id));
            }),
          );
          toast({
            title: t('editor.save.droppedKnowledge', { count: result.droppedKnowledge.length }),
            tone: 'info',
          });
        }
        setSaveState('idle');
        return true;
      } catch (caught) {
        const error = toApiRequestError(caught);
        if (error.code === 'conflict') setSaveState('conflict');
        else if (error.code === 'network_error') setSaveState('offline');
        else setSaveState('error');
        if (RETRYABLE.has(error.code)) {
          window.setTimeout(() => setRetryTick((n) => n + 1), RETRY_DELAY_MS);
        }
        return false;
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = run;
    return run;
  }, [row.id, store, t, toast]);

  // Autosave shortly after the last change; a failed save is retried on the next tick.
  useEffect(() => {
    if (!dirty || saveState === 'saving' || saveState === 'conflict') return;
    const timer = window.setTimeout(() => void saveNow(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [dirty, json, saveState, retryTick, saveNow]);

  const { blocker, allowNextNavigation } = useUnsavedGuard(dirty || saveState === 'saving');
  // Leaving with unsaved changes: save first, and ask only if saving fails.
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let cancelled = false;
    void (async () => {
      const ok = saveState !== 'conflict' && (await saveNow());
      if (cancelled) return;
      if (ok) blocker.proceed();
      else setLeaveOpen(true);
    })();
    return () => {
      cancelled = true;
    };
    // The blocker object changes identity on every state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocker.state]);

  const update = useCallback(
    (mutate: (draft: SimulationDefinition) => void) => {
      if (readOnly) return;
      setDefinition((current) => produce(current, mutate));
    },
    [readOnly],
  );
  const touch = useCallback(
    (path: string) =>
      setTouched((current) => (current.has(path) ? current : new Set(current).add(path))),
    [],
  );
  const visible = useCallback((path: string) => showAll || touched.has(path), [showAll, touched]);
  const context = useMemo<EditorContextValue>(
    () => ({
      definition,
      update,
      touch,
      readOnly,
      errorFor: (path) => {
        const issue = issueByPath.get(path);
        return issue && visible(path) ? t(`editor.validation.${issue.code}`) : undefined;
      },
      hasErrorUnder: (prefix) =>
        issues.some((issue) => issue.path.startsWith(prefix) && visible(issue.path)),
    }),
    [definition, update, touch, readOnly, issueByPath, issues, visible, t],
  );

  const knowledge = useApiQuery(
    `knowledge:${store.kind}:${row.organizationId ?? 'demo'}`,
    (signal) => store.knowledgeBases(row.organizationId, signal),
  );

  function goTo(issue: DefinitionIssue) {
    setShowAll(true);
    setTab(issue.section);
    window.setTimeout(() => {
      const target = document.getElementById(fieldId(issue.path));
      const focusable = target?.matches('input, textarea, select, [tabindex]')
        ? target
        : target?.querySelector<HTMLElement>('input, textarea, select');
      focusable?.focus();
    }, 60);
  }

  async function duplicate() {
    if (dirty && !(await saveNow())) return;
    try {
      const copy = await store.duplicate(
        row.id,
        t('editor.actions.copyName', { name: title }).slice(0, 160),
      );
      toast({ title: t('editor.actions.duplicated') });
      allowNextNavigation();
      navigate(`/simulations/${copy.simulation.id}/edit`);
    } catch (caught) {
      toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });
    }
  }

  async function setStatus(status: 'archived' | 'draft') {
    if (dirty && !(await saveNow())) return;
    try {
      const next = await store.setStatus(row.id, status);
      setRow(next);
      toast({
        title: t(status === 'archived' ? 'editor.actions.archived' : 'editor.actions.restored'),
      });
    } catch (caught) {
      toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });
    }
  }

  const statusText = readOnly
    ? t('editor.save.readOnly')
    : saveState === 'saving'
      ? t('editor.save.saving')
      : saveState === 'error'
        ? t('editor.save.error')
        : saveState === 'offline'
          ? t('editor.save.offline')
          : dirty
            ? t('editor.save.unsaved')
            : t('editor.save.saved');

  const issuesBySection = useMemo(() => {
    const counts: Partial<Record<EditorTab, number>> = {};
    for (const issue of issues) counts[issue.section] = (counts[issue.section] ?? 0) + 1;
    return counts;
  }, [issues]);
  const tabItems = EDITOR_TABS.map((value) => ({
    value,
    label: t(`editor.tabs.${value}`),
    badge: showAll ? issuesBySection[value] : undefined,
    badgeTone: 'danger' as const,
  }));

  const isExample = row.source === 'example';
  const canArchive = !isExample && row.status !== 'published';

  return (
    <EditorContext value={context}>
      <div className="min-h-dvh bg-canvas">
        <SkipLink />
        <TabsRoot value={tab} onValueChange={setTab}>
          <header className="sticky top-0 z-30 border-b border-rule bg-sheet" data-print-hide>
            <div className="mx-auto max-w-5xl px-4 sm:px-6">
              <div className="flex h-14 items-center gap-2">
                <BackLink to="/simulations" className="-ms-2">
                  {t('editor.back')}
                </BackLink>
                <div className="flex-1" />
                <span
                  className="sr-only max-w-64 truncate text-meta text-ink-muted sm:not-sr-only sm:inline"
                  role="status"
                  aria-live="polite"
                >
                  {statusText}
                </span>
                {!readOnly && store.kind === 'server' && row.status !== 'archived' && (
                  <Button size="sm" onClick={() => setPublishOpen(true)}>
                    <Send aria-hidden="true" className="size-4" />
                    {t('publishing.open')}
                  </Button>
                )}
                {!readOnly && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!dirty || saveState === 'conflict'}
                    loading={saveState === 'saving'}
                    onClick={() => void saveNow()}
                  >
                    {t('editor.save.now')}
                  </Button>
                )}
                <ActionMenu
                  label={t('editor.actions.label')}
                  actions={[
                    {
                      label: t('editor.actions.duplicate'),
                      icon: <Copy />,
                      onSelect: () => void duplicate(),
                    },
                    ...(store.kind === 'server'
                      ? [
                          {
                            label: t('editor.actions.results'),
                            icon: <ChartColumn />,
                            onSelect: () => navigate(`/simulations/${row.id}/results`),
                          },
                        ]
                      : []),
                    {
                      label: t('editor.actions.export'),
                      icon: <Download />,
                      onSelect: () => {
                        downloadDefinition(definition, row.reference);
                        toast({ title: t('editor.actions.exported') });
                      },
                    },
                    ...(canArchive
                      ? [
                          row.status === 'archived'
                            ? {
                                label: t('editor.actions.restore'),
                                icon: <ArchiveRestore />,
                                onSelect: () => void setStatus('draft'),
                              }
                            : {
                                label: t('editor.actions.archive'),
                                icon: <Archive />,
                                onSelect: () => setConfirmArchive(true),
                              },
                        ]
                      : []),
                  ]}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-1 pt-1">
                <h1 className="min-w-0 text-xl font-semibold leading-8">{title}</h1>
                <RefCode className="text-meta">{row.reference}</RefCode>
                <SimulationStatusBadge status={row.status} />
                {store.kind === 'browser' && !isExample && (
                  <SampleTag
                    label={t('editor.save.browserTag')}
                    detail={t('editor.save.browserDetail')}
                  />
                )}
                {isExample && <Badge tone="info">{t('simulations.sources.example')}</Badge>}
                <span className="text-meta text-ink-muted sm:hidden" aria-hidden="true">
                  {statusText}
                </span>
              </div>
              <TabList
                items={tabItems}
                label={t('editor.tabsLabel')}
                className="-mx-2"
                value={tab}
              />
            </div>
          </header>
          <DemoBar />
          <main
            id="main"
            tabIndex={-1}
            className="mx-auto max-w-3xl px-4 pb-16 pt-6 focus:outline-none sm:px-6"
          >
            {saveState === 'conflict' && (
              <Notice
                tone="warning"
                title={t('editor.save.conflictTitle')}
                className="mb-6"
                action={
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={onReload}>
                      {t('editor.save.loadLatest')}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={async () => {
                        try {
                          const current = await store.get(row.id);
                          revision.current = current.simulation.revision;
                          setSaveState('idle');
                          await saveNow();
                        } catch (caught) {
                          toast({
                            title: t(`errors.${toApiRequestError(caught).code}`),
                            tone: 'error',
                          });
                        }
                      }}
                    >
                      {t('editor.save.keepMine')}
                    </Button>
                  </div>
                }
              >
                {t('editor.save.conflictBody')}
              </Notice>
            )}
            {readOnly && (
              <Notice
                tone="info"
                title={t(
                  isExample ? 'editor.readOnly.exampleTitle' : 'editor.readOnly.archivedTitle',
                )}
                className="mb-6"
                action={
                  isExample || row.status !== 'archived' ? (
                    <Button size="sm" onClick={() => void duplicate()}>
                      {t('editor.readOnly.duplicate')}
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => void setStatus('draft')}>
                      {t('editor.readOnly.restore')}
                    </Button>
                  )
                }
              >
                {t(isExample ? 'editor.readOnly.exampleBody' : 'editor.readOnly.archivedBody')}
              </Notice>
            )}
            <TabPanel value="general">
              <GeneralSection />
            </TabPanel>
            <TabPanel value="character">
              <CharacterSection />
            </TabPanel>
            <TabPanel value="scenario">
              <ScenarioSection />
            </TabPanel>
            <TabPanel value="behavior">
              <BehaviorSection />
            </TabPanel>
            <TabPanel value="knowledge">
              <KnowledgeSection options={knowledge} />
            </TabPanel>
            <TabPanel value="evaluation">
              <EvaluationSection />
            </TabPanel>
            <TabPanel value="advanced">
              <AdvancedSection />
            </TabPanel>
            <TabPanel value="preview">
              <PreviewPanel store={store} issues={issues} onGoTo={goTo} />
            </TabPanel>
          </main>
        </TabsRoot>

        {publishOpen && (
          <PublishDialog
            open
            onOpenChange={setPublishOpen}
            simulationId={row.id}
            getRevision={() => revision.current}
            dirty={dirty}
            issueCount={issues.length}
          />
        )}
        <ConfirmDialog
          open={confirmArchive}
          onOpenChange={setConfirmArchive}
          title={t('editor.actions.archiveTitle')}
          description={t('editor.actions.archiveBody')}
          confirmLabel={t('editor.actions.archiveConfirm')}
          onConfirm={() => {
            setConfirmArchive(false);
            void setStatus('archived');
          }}
        />
        <ConfirmDialog
          open={leaveOpen}
          onOpenChange={(open) => {
            setLeaveOpen(open);
            if (!open && blocker.state === 'blocked') blocker.reset();
          }}
          title={t('editor.leave.title')}
          description={t('editor.leave.description')}
          confirmLabel={t('editor.leave.confirm')}
          tone="danger"
          onConfirm={() => {
            setLeaveOpen(false);
            if (blocker.state === 'blocked') blocker.proceed();
          }}
        />
      </div>
    </EditorContext>
  );
}
