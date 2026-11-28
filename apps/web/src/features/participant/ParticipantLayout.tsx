import { Check, FlaskConical } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Outlet, useLocation, useParams } from 'react-router';
import { LanguageSwitcher } from '../../app/LanguageSwitcher';
import { PageSuspense } from '../../app/PageSuspense';
import { SkipLink } from '../../app/SkipLink';
import { Wordmark } from '../../app/Wordmark';
import { ErrorState, Skeleton } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { useApiQuery } from '../../lib/use-api-query';
import { ParticipantSessionProvider } from './ParticipantSessionProvider';

const STEPS = ['briefing', 'conversation', 'feedback'] as const;

function stepFor(pathname: string): (typeof STEPS)[number] {
  if (pathname.endsWith('/conversation')) return 'conversation';
  if (pathname.endsWith('/report')) return 'feedback';
  return 'briefing';
}

/**
 * The participant workspace runs only the scripted demo until participant links arrive (Phase 7),
 * so it is labelled in every application mode, including when creators rehearse on live models.
 */
function DemoPill() {
  const { t } = useI18n();
  return (
    <Popover.Root>
      <Popover.Trigger className="inline-flex h-7 items-center gap-1.5 rounded-full bg-warning-bg px-2.5 text-meta font-medium text-warning ring-1 ring-inset ring-warning-rule transition-colors hover:bg-warning-rule/40">
        <FlaskConical aria-hidden="true" className="size-3.5" />
        {t('demo.participantBadge')}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          align="end"
          className="z-50 max-w-72 rounded-sheet border border-rule bg-sheet p-3 text-sm leading-6 text-ink shadow-overlay"
        >
          {t('demo.participantExplanation')}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * Participant workspace: white ground, no creator navigation, a three-step indicator.
 * The wordmark is deliberately not a link, so participants have no path into creator screens.
 */
export function ParticipantLayout() {
  const { simulationId = '' } = useParams();
  const { pathname } = useLocation();
  const { t } = useI18n();
  const query = useApiQuery(`participant:${simulationId}`, (signal) =>
    api.getDemoSimulation(simulationId, signal),
  );
  const current = stepFor(pathname);
  const currentIndex = STEPS.indexOf(current);

  return (
    <div className="min-h-dvh bg-sheet">
      <SkipLink />
      <header className="border-b border-rule" data-print-hide>
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Wordmark />
          <nav
            aria-label={t('participant.steps.label')}
            className="hidden flex-1 justify-center md:flex"
          >
            <ol className="flex items-center gap-2 text-meta">
              {STEPS.map((step, index) => {
                const done = index < currentIndex;
                const active = index === currentIndex;
                return (
                  <li
                    key={step}
                    className="flex items-center gap-2"
                    aria-current={active ? 'step' : undefined}
                  >
                    {index > 0 && <span aria-hidden="true" className="h-px w-6 bg-rule-strong" />}
                    <span
                      className={cn(
                        'grid size-5 place-items-center rounded-full text-[11px] font-semibold tabular-nums',
                        active
                          ? 'bg-plum-900 text-white'
                          : done
                            ? 'bg-plum-100 text-plum-700'
                            : 'bg-canvas text-ink-subtle ring-1 ring-inset ring-rule-strong',
                      )}
                    >
                      {done ? (
                        <Check aria-hidden="true" className="size-3" strokeWidth={3} />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span className={cn(active ? 'font-semibold text-ink' : 'text-ink-muted')}>
                      {t(`participant.steps.${step}`)}
                    </span>
                  </li>
                );
              })}
            </ol>
          </nav>
          <div className="flex flex-1 items-center justify-end gap-1 md:flex-none">
            <DemoPill />
            <LanguageSwitcher />
          </div>
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto max-w-5xl px-4 py-6 focus:outline-none sm:px-6 sm:py-10"
      >
        {query.status === 'loading' && (
          <div role="status" aria-label={t('common.loading')} className="space-y-4">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}
        {query.status === 'error' && <ErrorState error={query.error} onRetry={query.reload} />}
        {query.status === 'success' && (
          <ParticipantSessionProvider key={query.data.id} simulation={query.data}>
            <PageSuspense>
              <Outlet />
            </PageSuspense>
          </ParticipantSessionProvider>
        )}
      </main>
    </div>
  );
}
