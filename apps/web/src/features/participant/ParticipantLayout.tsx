import { Check, FlaskConical, Link2Off } from 'lucide-react';
import type { ReactNode } from 'react';
import { Popover } from 'radix-ui';
import type { ParticipantBranding } from '@ngg/shared';
import { Outlet, useLocation, useParams } from 'react-router';
import { LanguageSwitcher } from '../../app/LanguageSwitcher';
import { PageSuspense } from '../../app/PageSuspense';
import { SkipLink } from '../../app/SkipLink';
import { Wordmark } from '../../app/Wordmark';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { api, apiUrl, participantApi } from '../../lib/api';
import { cn } from '../../lib/cn';
import { useApiQuery } from '../../lib/use-api-query';
import { accentStyle } from './branding';
import { LiveSessionProvider } from './LiveSessionProvider';
import { ParticipantSessionProvider } from './ParticipantSessionProvider';
import { useParticipantSession } from './session-context';

const STEPS = ['briefing', 'conversation', 'feedback'] as const;

function stepFor(pathname: string): (typeof STEPS)[number] {
  if (pathname.endsWith('/conversation')) return 'conversation';
  if (pathname.endsWith('/report')) return 'feedback';
  return 'briefing';
}

/** Label for demo output: the scripted demo, or the deterministic provider in demo mode. */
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

/** The organisation's logo and name, in place of NGG's wordmark. */
function OrganizationIdentity({ branding }: { branding: ParticipantBranding }) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 items-center gap-2.5" data-testid="org-identity">
      {branding.logoUrl && (
        <img
          src={apiUrl(branding.logoUrl)}
          // The name follows as text; without one, the image names the organisation.
          alt={branding.displayName ? '' : t('participant.brand.logo')}
          className="h-8 w-auto max-w-36 shrink-0 object-contain"
        />
      )}
      {branding.displayName && (
        <span className="truncate text-sm font-semibold">{branding.displayName}</span>
      )}
    </span>
  );
}

/**
 * Participant workspace frame: white ground, no creator navigation, a three-step indicator.
 * An organisation with branding shows its logo, name and accent; NGG remains the platform,
 * named in the footer. Without branding, NGG's identity is shown.
 */
function ParticipantShell({
  badge,
  branding = null,
  children,
}: {
  badge: ReactNode;
  branding?: ParticipantBranding | null;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const { t } = useI18n();
  const current = stepFor(pathname);
  const currentIndex = STEPS.indexOf(current);
  const branded = Boolean(branding && (branding.displayName || branding.logoUrl));

  return (
    <div
      className="flex min-h-dvh flex-col bg-sheet"
      style={accentStyle(branding?.accentColor ?? null)}
    >
      <SkipLink />
      <header className="border-b border-rule" data-print-hide>
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-3 px-4 sm:px-6">
          {branded && branding ? <OrganizationIdentity branding={branding} /> : <Wordmark />}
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
            {badge}
            <LanguageSwitcher />
          </div>
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 focus:outline-none sm:px-6 sm:py-10"
      >
        {children}
      </main>
      {branded && (
        <footer className="mx-auto w-full max-w-5xl px-4 pb-6 sm:px-6" data-print-hide>
          <p className="text-meta text-ink-subtle">{t('participant.brand.poweredBy')}</p>
        </footer>
      )}
    </div>
  );
}

/** The live shell, branded from the session (or the link, before the session starts). */
function LiveShell({ children }: { children: ReactNode }) {
  const { branding } = useParticipantSession();
  return (
    <ParticipantShell badge={<SimulatedBadge />} branding={branding}>
      {children}
    </ParticipantShell>
  );
}

function Loading() {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t('common.loading')} className="space-y-4">
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/**
 * The scripted demo participant (`/p/:simulationId`): fictional examples and the deterministic
 * provider, labelled in every application mode. The wordmark is not a link, so participants
 * have no path into creator screens.
 */
export function ParticipantLayout() {
  const { simulationId = '' } = useParams();
  const query = useApiQuery(`participant:${simulationId}`, (signal) =>
    api.getDemoSimulation(simulationId, signal),
  );
  return (
    <ParticipantShell badge={<DemoPill />}>
      {query.status === 'loading' && <Loading />}
      {query.status === 'error' && <ErrorState error={query.error} onRetry={query.reload} />}
      {query.status === 'success' && (
        <ParticipantSessionProvider key={query.data.id} simulation={query.data}>
          <PageSuspense>
            <Outlet />
          </PageSuspense>
        </ParticipantSessionProvider>
      )}
    </ParticipantShell>
  );
}

/**
 * A live session from a participant link (`/join/:token`): the published version, a session
 * on the server that survives a refresh or a dropped connection, and live models. Output of the
 * demo provider (demo mode with a database) is labelled.
 */
export function LiveParticipantLayout() {
  const { token = '' } = useParams();
  const { t } = useI18n();
  const query = useApiQuery(`join:${token}`, async (signal) => {
    const preview = await participantApi.preview(token, signal);
    const session = preview.existingSession
      ? await participantApi.session(signal).catch(() => null)
      : null;
    return { preview, session };
  });
  const simulation =
    query.status === 'success'
      ? (query.data.session?.simulation ?? query.data.preview.simulation)
      : null;

  if (query.status !== 'success' || !simulation) {
    return (
      <ParticipantShell
        badge={null}
        branding={query.status === 'success' ? query.data.preview.branding : null}
      >
        {query.status === 'loading' && <Loading />}
        {query.status === 'error' && <ErrorState error={query.error} onRetry={query.reload} />}
        {query.status === 'success' && (
          <EmptyState
            icon={Link2Off}
            title={t('participant.live.unavailableTitle')}
            description={t(`participant.live.linkStatus.${query.data.preview.status}`)}
          />
        )}
      </ParticipantShell>
    );
  }
  return (
    <LiveSessionProvider
      key={token}
      token={token}
      simulation={simulation}
      initial={query.data.session}
      preview={query.data.preview}
    >
      <LiveShell>
        <PageSuspense>
          <Outlet />
        </PageSuspense>
      </LiveShell>
    </LiveSessionProvider>
  );
}

/** Labels a live session whose replies come from the demo provider (demo mode with a database). */
function SimulatedBadge() {
  const { simulated } = useParticipantSession();
  return simulated ? <DemoPill /> : null;
}
