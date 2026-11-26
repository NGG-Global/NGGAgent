import { ExternalLink, FileQuestion } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { Simulation } from '@ngg/shared';
import { DemoBar } from '../../app/DemoBar';
import { SkipLink } from '../../app/SkipLink';
import { RefCode, SampleTag } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { BackLink } from '../../components/ui/Layout';
import { ConfirmDialog } from '../../components/ui/Overlay';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { TabList, TabPanel, TabsRoot } from '../../components/ui/Tabs';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { api } from '../../lib/api';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';
import { SimulationStatusBadge } from '../simulations/SimulationStatusBadge';
import { useStudioSimulations } from '../simulations/use-studio-simulations';
import {
  emptyDraft,
  fieldId,
  fromSimulation,
  nextLocalReference,
  readLocalDrafts,
  saveLocalDraft,
  validateDraft,
} from './draft-model';
import type { EditorDraft, EditorTab, FieldIssue } from './draft-model';
import {
  CharacterSection,
  DetailsSection,
  EvaluationSection,
  KnowledgeSection,
  ScenarioSection,
} from './EditorSections';
import { PublishSection } from './PublishSection';
import { TestConsole } from './TestConsole';
import { useUnsavedGuard } from './use-unsaved-guard';

const TABS: readonly EditorTab[] = [
  'details',
  'character',
  'scenario',
  'evaluation',
  'knowledge',
  'test',
  'publish',
];

/** Loads the draft (browser copy first, then the server) and hands it to the form. */
export function EditorPage({ isNew = false }: { isNew?: boolean }) {
  const { simulationId = '' } = useParams();
  const { t } = useI18n();
  const studio = useStudioSimulations();
  const local = useMemo(() => readLocalDrafts()[simulationId], [simulationId]);
  const server = useApiQuery(`studio-simulation:${isNew ? 'new' : simulationId}`, (signal) =>
    isNew || local ? Promise.resolve(null) : api.getStudioSimulation(simulationId, signal),
  );

  if (isNew) {
    if (studio.status !== 'success') return <EditorSkeleton />;
    const reference = nextLocalReference(studio.data.map((row) => row.reference));
    const id = `draft-${reference.toLowerCase()}`;
    return (
      <EditorForm key={id} initial={emptyDraft(id, reference)} isNew serverSimulation={null} />
    );
  }
  if (local)
    return (
      <EditorForm
        key={simulationId}
        initial={local.draft}
        savedAt={local.savedAt}
        serverSimulation={null}
      />
    );
  if (server.status === 'loading') return <EditorSkeleton />;
  if (server.status === 'error') {
    return (
      <EditorFrame title={t('editor.notFoundTitle')}>
        {server.error.code === 'not_found' ? (
          <EmptyState
            icon={FileQuestion}
            title={t('editor.notFoundTitle')}
            description={t('editor.notFoundDescription')}
          />
        ) : (
          <ErrorState error={server.error} onRetry={server.reload} />
        )}
      </EditorFrame>
    );
  }
  if (!server.data) return <EditorSkeleton />;
  return (
    <EditorForm
      key={simulationId}
      initial={fromSimulation(server.data)}
      serverSimulation={server.data}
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

function EditorForm({
  initial,
  isNew = false,
  savedAt: initialSavedAt,
  serverSimulation,
}: {
  initial: EditorDraft;
  isNew?: boolean;
  savedAt?: string;
  serverSimulation: Simulation | null;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(() => (isNew ? '' : JSON.stringify(initial)));
  const [savedAt, setSavedAt] = useState(initialSavedAt);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);

  const requestedTab = searchParams.get('tab') as EditorTab | null;
  const tab: EditorTab = requestedTab && TABS.includes(requestedTab) ? requestedTab : 'details';
  const setTab = useCallback(
    (next: EditorTab) =>
      setSearchParams(
        (params) => {
          params.set('tab', next);
          return params;
        },
        { replace: true },
      ),
    [setSearchParams],
  );

  const dirty = JSON.stringify(draft) !== saved;
  const { blocker, allowNextNavigation } = useUnsavedGuard(dirty);
  const issues = useMemo(() => validateDraft(draft), [draft]);
  const issueByPath = useMemo(() => new Map(issues.map((issue) => [issue.path, issue])), [issues]);
  const issuesByTab = useMemo(() => {
    const counts: Partial<Record<EditorTab, number>> = {};
    for (const issue of issues) counts[issue.tab] = (counts[issue.tab] ?? 0) + 1;
    return counts;
  }, [issues]);

  const title = draft.title.trim() || t('editor.newTitle');
  usePageTitle(title);

  const update = useCallback((mutate: (draft: EditorDraft) => void) => {
    setDraft((current) => {
      const next = structuredClone(current);
      mutate(next);
      return next;
    });
  }, []);
  const touch = useCallback(
    (path: string) => setTouched((current) => new Set(current).add(path)),
    [],
  );
  const errorFor = useCallback(
    (path: string) => {
      const issue = issueByPath.get(path);
      return issue && (showAll || touched.has(path)) ? t(issue.message, issue.params) : undefined;
    },
    [issueByPath, showAll, touched, t],
  );

  function save() {
    const stored = saveLocalDraft(draft);
    setSaved(JSON.stringify(draft));
    setSavedAt(stored.savedAt);
    setShowAll(true);
    toast({ title: t('editor.saved'), description: t('editor.savedDescription') });
    if (isNew) {
      allowNextNavigation();
      navigate(`/simulations/${draft.id}/edit?tab=${tab}`, { replace: true });
    }
  }

  function goTo(issue: FieldIssue) {
    setShowAll(true);
    setTab(issue.tab);
    // Focus after the target panel has rendered.
    window.setTimeout(() => document.getElementById(fieldId(issue.path))?.focus(), 50);
  }

  const sectionProps = { draft, update, errorFor, touch };
  const isPublishedOnServer = serverSimulation?.status === 'published';
  const tabItems = TABS.map((value) => ({
    value,
    label: t(`editor.tabs.${value}`),
    badge: showAll ? issuesByTab[value] : undefined,
    badgeTone: 'danger' as const,
  }));

  return (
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
              <span className="hidden text-meta text-ink-muted sm:inline" aria-live="polite">
                {dirty ? t('editor.unsaved') : savedAt || !isNew ? t('editor.allSaved') : ''}
              </span>
              {isPublishedOnServer && (
                <span className="hidden sm:block">
                  <Button asChild size="sm" variant="ghost">
                    <Link to={`/p/${draft.id}`} target="_blank" rel="noopener">
                      <ExternalLink aria-hidden="true" className="size-4" />
                      {t('editor.preview')}
                    </Link>
                  </Button>
                </span>
              )}
              <Button variant="primary" size="sm" onClick={save} disabled={!dirty}>
                {t('editor.save')}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-1 pt-1">
              <h1 className="min-w-0 text-xl font-semibold leading-8">{title}</h1>
              <RefCode className="text-meta">{draft.reference}</RefCode>
              <SimulationStatusBadge status={draft.status} />
              <SampleTag label={t('editor.storageTag')} detail={t('editor.storageNotice')} />
            </div>
            <TabList items={tabItems} label={t('editor.tabsLabel')} className="-mx-2" value={tab} />
          </div>
        </header>
        <DemoBar />
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto max-w-3xl px-4 pb-16 pt-6 focus:outline-none sm:px-6"
        >
          <TabPanel value="details">
            <DetailsSection {...sectionProps} />
          </TabPanel>
          <TabPanel value="character">
            <CharacterSection {...sectionProps} />
          </TabPanel>
          <TabPanel value="scenario">
            <ScenarioSection {...sectionProps} />
          </TabPanel>
          <TabPanel value="evaluation">
            <EvaluationSection {...sectionProps} />
          </TabPanel>
          <TabPanel value="knowledge">
            <KnowledgeSection {...sectionProps} />
          </TabPanel>
          <TabPanel value="test">
            <p className="mb-4 max-w-[65ch] text-sm text-ink-on-canvas">{t('editor.test.intro')}</p>
            {isPublishedOnServer ? (
              <TestConsole simulationId={draft.id} />
            ) : (
              <EmptyState
                icon={FileQuestion}
                title={t('editor.test.unavailableTitle')}
                description={t('editor.test.unavailableDescription')}
                className="rounded-sheet border border-rule bg-sheet"
              />
            )}
          </TabPanel>
          <TabPanel value="publish">
            <PublishSection
              draft={draft}
              issues={issues}
              isPublishedOnServer={isPublishedOnServer}
              onGoTo={goTo}
            />
          </TabPanel>
        </main>
      </TabsRoot>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open && blocker.state === 'blocked') blocker.reset();
        }}
        title={t('editor.leave.title')}
        description={t('editor.leave.description')}
        confirmLabel={t('editor.leave.confirm')}
        tone="danger"
        onConfirm={() => blocker.state === 'blocked' && blocker.proceed()}
      />
    </div>
  );
}
