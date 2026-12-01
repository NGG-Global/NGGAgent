import { Copy, Link2, Pause, Play, RefreshCw, Settings2, ServerOff, Square } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { WORKSHOP_LIMITS } from '@ngg/shared';
import type {
  CapacityEstimate,
  ProviderHealth,
  Workshop,
  WorkshopControl,
  WorkshopDashboard,
} from '@ngg/shared';
import { SummaryStrip } from '../../components/charts/SummaryStrip';
import { Badge } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Choice';
import { Field, TextInput } from '../../components/ui/Field';
import { BackLink, FactList, PageHeader, Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { Dialog } from '../../components/ui/Overlay';
import { EmptyState, ErrorState, InlineSpinner, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { toApiRequestError, workshopApi } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { formatDateTime, formatPercent } from '../../lib/format';
import { usePageTitle } from '../../lib/use-page-title';
import { CapacityPanel } from './CapacityPanel';
import { STATUS_TONE } from './labels';

/** How often the dashboard refreshes while the page is visible. */
const REFRESH_MS = 10_000;

const STATE_TONE: Record<WorkshopDashboard['admission']['state'], Tone> = {
  not_started: 'info',
  open: 'success',
  paused: 'warning',
  closed: 'neutral',
  expired: 'neutral',
  cancelled: 'neutral',
};
const HEALTH_TONE: Record<ProviderHealth['health'], Tone> = {
  ok: 'success',
  degraded: 'warning',
  cooling_down: 'warning',
  circuit_open: 'danger',
};

/** Loads the dashboard now and every REFRESH_MS while the tab is visible; keeps the last data. */
function useDashboard(id: string) {
  const [data, setData] = useState<WorkshopDashboard | null>(null);
  const [error, setError] = useState<ApiRequestError | null>(null);
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    controller.current?.abort();
    const own = new AbortController();
    controller.current = own;
    try {
      const next = await workshopApi.dashboard(id, own.signal);
      if (!own.signal.aborted) {
        setData(next);
        setError(null);
      }
    } catch (caught) {
      if (!own.signal.aborted) setError(toApiRequestError(caught));
    }
  }, [id]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    tick();
    const timer = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      controller.current?.abort();
    };
  }, [refresh]);

  return { data, error, refresh, setData };
}

/**
 * The facilitator's live view of one workshop (`/workshops/:id`): who is waiting, talking and
 * done, pending feedback, the workshop's request budget and the service-wide AI state, with
 * the controls to pace admissions and feedback. No control shortens a conversation in progress.
 */
export function WorkshopDashboardPage() {
  const { workshopId = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const { data, error, refresh, setData } = useDashboard(workshopId);
  usePageTitle(data?.workshop.name ?? t('workshops.title'));
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'close' | 'cancel_waiting' | 'cancel_evaluations' | null>(
    null,
  );
  const [createdLink, setCreatedLink] = useState<CreatedWorkshopLinkView | null>(null);

  const run = useCallback(
    async (control: WorkshopControl, done?: string) => {
      setBusy(control.action);
      try {
        const workshop = await workshopApi.control(workshopId, control);
        setData((current) => (current ? { ...current, workshop } : current));
        if (done) toast({ title: done, tone: 'info' });
        await refresh();
        return true;
      } catch (caught) {
        toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [workshopId, refresh, setData, t, toast],
  );

  if (!data) {
    return (
      <>
        <BackLink to="/workshops" className="-ms-2 mb-2">
          {t('workshops.back')}
        </BackLink>
        <Sheet>
          {error ? (
            error.code === 'not_implemented' ? (
              <EmptyState
                icon={ServerOff}
                title={t('workshops.unavailableTitle')}
                description={t('workshops.unavailableBody')}
              />
            ) : (
              <div className="p-4">
                <ErrorState error={error} onRetry={() => void refresh()} />
              </div>
            )
          ) : (
            <SkeletonRows rows={6} label={t('common.loading')} />
          )}
        </Sheet>
      </>
    );
  }

  const { workshop, participants, evaluations, service, budget } = data;
  const closed = workshop.status === 'closed' || workshop.status === 'cancelled';

  return (
    <>
      <BackLink to="/workshops" className="-ms-2 mb-2">
        {t('workshops.back')}
      </BackLink>
      <PageHeader
        title={workshop.name}
        description={`${workshop.simulationTitle} · ${t('workshops.versionShort', { version: workshop.version })} · ${t(
          'workshops.dashboard.when',
          {
            starts: formatDateTime(workshop.startsAt, locale),
            ends: formatDateTime(workshop.endsAt, locale),
          },
        )}`}
        meta={
          <Badge tone={STATUS_TONE[workshop.status]} dot>
            {t(`workshops.status.${workshop.status}`)}
          </Badge>
        }
        actions={
          <>
            {workshop.status === 'planned' && (
              <Button asChild>
                <Link to={`/workshops/${workshop.id}/edit`}>
                  <Settings2 aria-hidden="true" className="size-4" />
                  {t('workshops.dashboard.edit')}
                </Link>
              </Button>
            )}
            {workshop.status === 'planned' && (
              <Button
                variant="primary"
                loading={busy === 'open'}
                onClick={() => void run({ action: 'open' }, t('workshops.dashboard.opened'))}
              >
                <Play aria-hidden="true" className="size-4" />
                {t('workshops.dashboard.open')}
              </Button>
            )}
            {workshop.status === 'open' && (
              <Button variant="danger" onClick={() => setConfirm('close')}>
                <Square aria-hidden="true" className="size-4" />
                {t('workshops.dashboard.close')}
              </Button>
            )}
          </>
        }
      />

      <div className="space-y-6">
        {service?.killSwitch && (
          <Notice tone="warning">{t('workshops.dashboard.service.killSwitch')}</Notice>
        )}
        {budget.used !== null && budget.used >= budget.limit && (
          <Notice tone="warning">{t('workshops.dashboard.budget.exhausted')}</Notice>
        )}
        {error && <Notice tone="error">{t('workshops.dashboard.stale')}</Notice>}

        <div className="border-y border-rule py-4">
          <SummaryStrip
            label={t('workshops.dashboard.summary')}
            figures={[
              {
                label: t('workshops.dashboard.figures.waiting'),
                value: String(participants.waiting),
              },
              {
                label: t('workshops.dashboard.figures.active'),
                value: String(participants.active),
              },
              {
                label: t('workshops.dashboard.figures.completed'),
                value: String(participants.completed),
              },
              {
                label: t('workshops.dashboard.figures.pending'),
                value: String(evaluations.pending),
              },
              {
                label: t('workshops.dashboard.figures.budget'),
                value:
                  budget.used === null
                    ? t('workshops.dashboard.budget.unknown')
                    : t('workshops.dashboard.budgetValue', {
                        used: budget.used,
                        limit: budget.limit,
                      }),
              },
            ]}
          />
          <p className="mt-2 text-meta text-ink-muted">
            {t('workshops.dashboard.refreshed', {
              time: new Date(data.generatedAt).toLocaleTimeString(
                locale === 'he' ? 'he-IL' : 'en-GB',
              ),
            })}
          </p>
        </div>

        <div className="grid items-start gap-6 xl:grid-cols-2">
          <AdmissionSheet
            dashboard={data}
            busy={busy}
            closed={closed}
            run={run}
            onCancelWaiting={() => setConfirm('cancel_waiting')}
          />
          <LinkSheet
            workshop={workshop}
            created={createdLink}
            closed={closed}
            onCreate={async (options) => {
              setBusy('link');
              try {
                const result = await workshopApi.createLink(workshop.id, options);
                setCreatedLink({ url: result.url, accessCode: result.accessCode });
                setData((current) =>
                  current ? { ...current, workshop: result.workshop } : current,
                );
              } catch (caught) {
                toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });
              } finally {
                setBusy(null);
              }
            }}
            busy={busy === 'link'}
          />
          <FeedbackSheet
            dashboard={data}
            busy={busy}
            run={run}
            refresh={refresh}
            onCancel={() => setConfirm('cancel_evaluations')}
          />
          <BudgetSheet workshop={workshop} budget={budget} busy={busy} run={run} />
        </div>

        <ServiceSheet service={service} />
        <EstimateSheet workshopId={workshop.id} />
      </div>

      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        size="sm"
        title={confirm ? t(`workshops.dashboard.confirm.${confirm}.title`) : ''}
        description={confirm ? t(`workshops.dashboard.confirm.${confirm}.body`) : ''}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              loading={busy !== null}
              onClick={async () => {
                if (!confirm) return;
                const control: WorkshopControl =
                  confirm === 'close'
                    ? { action: 'close' }
                    : confirm === 'cancel_waiting'
                      ? { action: 'cancel_waiting' }
                      : { action: 'cancel_evaluations' };
                if (await run(control, t(`workshops.dashboard.confirm.${confirm}.done`))) {
                  setConfirm(null);
                }
              }}
            >
              {confirm ? t(`workshops.dashboard.confirm.${confirm}.action`) : ''}
            </Button>
          </>
        }
      />
    </>
  );
}

type Run = (control: WorkshopControl, done?: string) => Promise<boolean>;

/** A number with its own save button (simultaneous limit, admission rate, budget, admit N). */
function NumberControl({
  label,
  hint,
  initial,
  min,
  max,
  action,
  busy,
  disabled,
  onSave,
}: {
  label: string;
  hint?: string;
  initial: number;
  min: number;
  max: number;
  action: string;
  busy: boolean;
  disabled?: boolean;
  onSave: (value: number) => void;
}) {
  const [value, setValue] = useState(String(initial));
  const n = Number(value);
  const valid = Number.isInteger(n) && n >= min && n <= max;
  return (
    <Field label={label} {...(hint ? { hint } : {})}>
      {({ id, describedBy }) => (
        <div className="flex gap-2">
          <TextInput
            id={id}
            aria-describedby={describedBy}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            value={value}
            disabled={disabled}
            onChange={(event) => setValue(event.target.value)}
            className="w-28 tabular-nums"
          />
          <Button
            disabled={disabled || !valid}
            loading={busy}
            onClick={() => {
              if (valid) onSave(n);
            }}
          >
            {action}
          </Button>
        </div>
      )}
    </Field>
  );
}

function AdmissionSheet({
  dashboard,
  busy,
  closed,
  run,
  onCancelWaiting,
}: {
  dashboard: WorkshopDashboard;
  busy: string | null;
  closed: boolean;
  run: Run;
  onCancelWaiting: () => void;
}) {
  const { t } = useI18n();
  const { workshop, admission, participants } = dashboard;
  return (
    <Sheet
      title={t('workshops.dashboard.admission.title')}
      meta={
        <Badge tone={STATE_TONE[admission.state]}>
          {t(`workshops.dashboard.admission.state.${admission.state}`)}
        </Badge>
      }
      className="min-w-0"
    >
      <div className="space-y-4 p-4">
        <FactList
          items={[
            {
              label: t('workshops.dashboard.admission.policy'),
              value: t(`workshops.form.policies.${workshop.admissionPolicy}`),
            },
            {
              label: t('workshops.dashboard.admission.freeSlots'),
              value: t('workshops.dashboard.ofValue', {
                value: admission.freeSlots,
                total: workshop.maxSimultaneous,
              }),
            },
            {
              label: t('workshops.dashboard.admission.admittedLastMinute'),
              value: admission.admittedLastMinute,
            },
            {
              label: t('workshops.dashboard.admission.admitted'),
              value: t('workshops.dashboard.ofValue', {
                value: participants.admitted,
                total: workshop.expectedParticipants,
              }),
            },
            ...(workshop.admissionPolicy === 'manual'
              ? [{ label: t('workshops.dashboard.admission.quota'), value: workshop.admitQuota }]
              : []),
          ]}
        />
        {!closed && (
          <div className="flex flex-wrap gap-2">
            {workshop.admissionPaused ? (
              <Button
                loading={busy === 'resume_admissions'}
                onClick={() => void run({ action: 'resume_admissions' })}
              >
                <Play aria-hidden="true" className="size-4" />
                {t('workshops.dashboard.admission.resume')}
              </Button>
            ) : (
              <Button
                loading={busy === 'pause_admissions'}
                onClick={() => void run({ action: 'pause_admissions' })}
              >
                <Pause aria-hidden="true" className="size-4" />
                {t('workshops.dashboard.admission.pause')}
              </Button>
            )}
            {participants.waiting > 0 && (
              <Button variant="danger" onClick={onCancelWaiting}>
                {t('workshops.dashboard.admission.cancelWaiting')}
              </Button>
            )}
          </div>
        )}
        {!closed && workshop.admissionPolicy === 'manual' && (
          <NumberControl
            key={`admit-${workshop.admitQuota}`}
            label={t('workshops.dashboard.admission.admitCount')}
            initial={Math.min(WORKSHOP_LIMITS.admitMax, Math.max(1, admission.freeSlots))}
            min={1}
            max={WORKSHOP_LIMITS.admitMax}
            action={t('workshops.dashboard.admission.admit')}
            busy={busy === 'admit'}
            onSave={(count) => void run({ action: 'admit', count })}
          />
        )}
        {!closed && (
          <NumberControl
            key={`simultaneous-${workshop.maxSimultaneous}`}
            label={t('workshops.dashboard.admission.simultaneous')}
            hint={t('workshops.dashboard.admission.lowerNote')}
            initial={workshop.maxSimultaneous}
            min={1}
            max={WORKSHOP_LIMITS.simultaneousMax}
            action={t('workshops.dashboard.update')}
            busy={busy === 'set_simultaneous'}
            onSave={(value) => void run({ action: 'set_simultaneous', value })}
          />
        )}
        {!closed && workshop.admissionPolicy === 'gradual' && (
          <NumberControl
            key={`rate-${workshop.admissionRatePerMinute}`}
            label={t('workshops.dashboard.admission.rate')}
            initial={workshop.admissionRatePerMinute}
            min={1}
            max={WORKSHOP_LIMITS.rateMax}
            action={t('workshops.dashboard.update')}
            busy={busy === 'set_rate'}
            onSave={(value) => void run({ action: 'set_rate', value })}
          />
        )}
      </div>
    </Sheet>
  );
}

interface CreatedWorkshopLinkView {
  url: string;
  accessCode: string | null;
}

function CopyValue({ value, testId, copied }: { value: string; testId: string; copied: string }) {
  const { t } = useI18n();
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <bdi
        dir="ltr"
        className="min-w-0 break-all rounded-control bg-sheet px-2 py-1 font-mono text-meta"
        data-testid={testId}
      >
        {value}
      </bdi>
      <Button
        size="sm"
        onClick={() =>
          void navigator.clipboard
            ?.writeText(value)
            .then(() => toast({ title: copied }))
            .catch(() => undefined)
        }
      >
        <Copy aria-hidden="true" className="size-4" />
        {t('workshops.dashboard.link.copy')}
      </Button>
    </div>
  );
}

function LinkSheet({
  workshop,
  created,
  closed,
  busy,
  onCreate,
}: {
  workshop: Workshop;
  created: CreatedWorkshopLinkView | null;
  closed: boolean;
  busy: boolean;
  onCreate: (options: { accessCode: boolean; requireSignIn: boolean }) => Promise<void>;
}) {
  const { t } = useI18n();
  const link = workshop.link;
  const [accessCode, setAccessCode] = useState(false);
  const [requireSignIn, setRequireSignIn] = useState(false);
  return (
    <Sheet title={t('workshops.dashboard.link.title')} className="min-w-0">
      <div className="space-y-4 p-4">
        {link ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={link.status === 'active' ? 'success' : 'neutral'}>
              {t(`workshops.dashboard.link.status.${link.status}`)}
            </Badge>
            <span className="text-ink-muted">
              {t('workshops.dashboard.link.sessions', { count: link.sessionsStarted })}
            </span>
            {(link.requiresCode || link.requireSignIn) && (
              <span className="text-ink-muted">
                {[
                  ...(link.requiresCode ? [t('publishing.access.code')] : []),
                  ...(link.requireSignIn ? [t('publishing.access.signIn')] : []),
                ].join(' · ')}
              </span>
            )}
          </p>
        ) : (
          <p className="text-sm text-ink-muted">{t('workshops.dashboard.link.none')}</p>
        )}
        {created && (
          <Notice tone="success" title={t('workshops.dashboard.link.createdTitle')}>
            <p className="mb-2">
              {created.accessCode
                ? t('workshops.dashboard.link.createdHintCode')
                : t('workshops.dashboard.link.createdHint')}
            </p>
            <div className="space-y-2">
              <CopyValue
                value={created.url}
                testId="workshop-link"
                copied={t('workshops.dashboard.link.copied')}
              />
              {created.accessCode && (
                <div>
                  <p className="mb-1 text-meta font-medium">{t('publishing.createdCode')}</p>
                  <CopyValue
                    value={created.accessCode}
                    testId="workshop-access-code"
                    copied={t('publishing.codeCopied')}
                  />
                </div>
              )}
            </div>
          </Notice>
        )}
        {!closed && (
          <div className="space-y-3">
            <Checkbox
              label={t('publishing.accessCode')}
              description={t('publishing.accessCodeHint')}
              checked={accessCode}
              onCheckedChange={setAccessCode}
            />
            <Checkbox
              label={t('publishing.requireSignIn')}
              description={t('publishing.requireSignInHint')}
              checked={requireSignIn}
              onCheckedChange={setRequireSignIn}
            />
            <Button loading={busy} onClick={() => void onCreate({ accessCode, requireSignIn })}>
              <Link2 aria-hidden="true" className="size-4" />
              {link ? t('workshops.dashboard.link.replace') : t('workshops.dashboard.link.create')}
            </Button>
            {link && (
              <p className="text-meta text-ink-muted">
                {t('workshops.dashboard.link.replaceHint')}
              </p>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/**
 * Feedback: counts, the timing switches and facilitator-driven processing. Processing runs
 * one step at a time while this page is open; nothing runs in the background, and every
 * session uses the participant's own job, so nothing is evaluated twice.
 */
function FeedbackSheet({
  dashboard,
  busy,
  run,
  refresh,
  onCancel,
}: {
  dashboard: WorkshopDashboard;
  busy: string | null;
  run: Run;
  refresh: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const { workshop, evaluations } = dashboard;
  const [processing, setProcessing] = useState<{ done: number; failed: number } | null>(null);
  const [outcome, setOutcome] = useState<'done' | 'failed' | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function process(retry: boolean) {
    const own = new AbortController();
    controller.current = own;
    let done = 0;
    let failed = 0;
    setOutcome(null);
    setProcessing({ done, failed });
    try {
      let again = retry;
      for (;;) {
        const step = await workshopApi.processEvaluations(workshop.id, {
          retry: again,
          signal: own.signal,
        });
        again = false;
        done += step.processed;
        failed = Math.max(failed, step.failed);
        setProcessing({ done, failed });
        void refresh();
        if (step.retryAfterMs === 0) break;
        await new Promise((resolve) => setTimeout(resolve, step.retryAfterMs));
        if (own.signal.aborted) break;
      }
      setOutcome(failed > 0 ? 'failed' : 'done');
    } catch {
      if (!own.signal.aborted) setOutcome('failed');
    } finally {
      setProcessing(null);
      controller.current = null;
    }
  }

  return (
    <Sheet
      title={t('workshops.dashboard.feedback.title')}
      meta={
        workshop.evaluationsPaused ? (
          <Badge tone="warning">{t('workshops.dashboard.feedback.paused')}</Badge>
        ) : undefined
      }
      className="min-w-0"
    >
      <div className="space-y-4 p-4">
        <FactList
          items={[
            {
              label: t('workshops.dashboard.feedback.timing'),
              value: t(`workshops.form.timings.${workshop.evaluationTiming}`),
            },
            { label: t('workshops.dashboard.feedback.ready'), value: evaluations.ready },
            { label: t('workshops.dashboard.feedback.pending'), value: evaluations.pending },
            { label: t('workshops.dashboard.feedback.cancelled'), value: evaluations.cancelled },
          ]}
        />
        {processing ? (
          <div className="flex flex-wrap items-center gap-3">
            <InlineSpinner
              label={t('workshops.dashboard.feedback.processing', { done: processing.done })}
            />
            <Button size="sm" onClick={() => controller.current?.abort()}>
              {t('workshops.dashboard.feedback.stop')}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={evaluations.pending === 0 || workshop.evaluationsPaused}
              onClick={() => void process(false)}
            >
              {t('workshops.dashboard.feedback.process')}
            </Button>
            {workshop.evaluationsPaused ? (
              <Button
                loading={busy === 'resume_evaluations'}
                onClick={() => void run({ action: 'resume_evaluations' })}
              >
                {t('workshops.dashboard.feedback.resume')}
              </Button>
            ) : (
              <Button
                loading={busy === 'defer_evaluations'}
                onClick={() => void run({ action: 'defer_evaluations' })}
              >
                {t('workshops.dashboard.feedback.defer')}
              </Button>
            )}
            {workshop.evaluationTiming !== 'immediate' && !workshop.evaluationsReleasedAt && (
              <Button
                loading={busy === 'release_evaluations'}
                onClick={() =>
                  void run(
                    { action: 'release_evaluations' },
                    t('workshops.dashboard.feedback.released'),
                  )
                }
              >
                {t('workshops.dashboard.feedback.release')}
              </Button>
            )}
            {evaluations.pending > 0 && (
              <Button variant="danger" onClick={onCancel}>
                {t('workshops.dashboard.feedback.cancel')}
              </Button>
            )}
          </div>
        )}
        <p className="text-meta text-ink-muted">{t('workshops.dashboard.feedback.processHint')}</p>
        {outcome === 'done' && (
          <Notice tone="success">{t('workshops.dashboard.feedback.processDone')}</Notice>
        )}
        {outcome === 'failed' && (
          <Notice
            tone="warning"
            action={
              <Button size="sm" onClick={() => void process(true)}>
                {t('workshops.dashboard.feedback.retry')}
              </Button>
            }
          >
            {t('workshops.dashboard.feedback.processFailed')}
          </Notice>
        )}
      </div>
    </Sheet>
  );
}

function BudgetSheet({
  workshop,
  budget,
  busy,
  run,
}: {
  workshop: Workshop;
  budget: WorkshopDashboard['budget'];
  busy: string | null;
  run: Run;
}) {
  const { t } = useI18n();
  const minimum = Math.max(WORKSHOP_LIMITS.budgetMin, (budget.used ?? 0) + budget.committed);
  return (
    <Sheet title={t('workshops.dashboard.budget.title')} className="min-w-0">
      <div className="space-y-4 p-4">
        <FactList
          items={[
            {
              label: t('workshops.dashboard.budget.used'),
              value: budget.used === null ? t('workshops.dashboard.budget.unknown') : budget.used,
            },
            { label: t('workshops.dashboard.budget.committed'), value: budget.committed },
            { label: t('workshops.dashboard.budget.limit'), value: budget.limit },
          ]}
        />
        <NumberControl
          key={`budget-${workshop.requestBudget}`}
          label={t('workshops.dashboard.budget.set')}
          hint={t('workshops.dashboard.budget.minimum', { min: minimum })}
          initial={workshop.requestBudget}
          min={minimum}
          max={WORKSHOP_LIMITS.budgetMax}
          action={t('workshops.dashboard.update')}
          busy={busy === 'set_budget'}
          onSave={(value) => void run({ action: 'set_budget', value })}
        />
      </div>
    </Sheet>
  );
}

function ServiceSheet({ service }: { service: WorkshopDashboard['service'] }) {
  const { t, locale } = useI18n();
  const seconds = (ms: number | null) =>
    ms === null
      ? '—'
      : t('workshops.dashboard.service.seconds', {
          value: new Intl.NumberFormat(locale === 'he' ? 'he-IL' : 'en-GB', {
            maximumFractionDigits: 1,
          }).format(ms / 1000),
        });
  return (
    <Sheet
      title={t('workshops.dashboard.service.title')}
      meta={
        <span className="text-meta text-ink-muted">{t('workshops.dashboard.service.scope')}</span>
      }
      className="min-w-0"
    >
      {!service ? (
        <p className="p-4 text-sm text-ink-muted">{t('workshops.dashboard.service.unavailable')}</p>
      ) : (
        <>
          <div className="p-4">
            <FactList
              items={[
                {
                  label: t('workshops.dashboard.service.queue'),
                  value: t('workshops.dashboard.service.queueValue', service.queue),
                },
                {
                  label: t('workshops.dashboard.service.dayRemaining'),
                  value: service.dayRequestsRemaining ?? '—',
                },
              ]}
            />
          </div>
          <Table label={t('workshops.dashboard.service.title')}>
            <THead>
              <Th>{t('workshops.dashboard.service.columns.model')}</Th>
              <Th>{t('workshops.dashboard.service.columns.health')}</Th>
              <Th className="text-end">{t('workshops.dashboard.service.columns.p50')}</Th>
              <Th className="text-end">{t('workshops.dashboard.service.columns.p95')}</Th>
              <Th className="hidden text-end md:table-cell">
                {t('workshops.dashboard.service.columns.failures')}
              </Th>
              <Th className="hidden text-end md:table-cell">
                {t('workshops.dashboard.service.columns.inFlight')}
              </Th>
              <Th className="text-end">{t('workshops.dashboard.service.columns.remaining')}</Th>
            </THead>
            <tbody>
              {service.providers.map((p) => (
                <Tr key={p.modelKey}>
                  <Td>
                    <span className="block font-medium">{p.label}</span>
                    <span className="text-meta text-ink-muted">{p.provider}</span>
                  </Td>
                  <Td>
                    <Badge tone={HEALTH_TONE[p.health]}>
                      {t(`workshops.dashboard.service.health.${p.health}`)}
                    </Badge>
                  </Td>
                  <Td className="text-end tabular-nums">{seconds(p.latencyP50Ms)}</Td>
                  <Td className="text-end tabular-nums">{seconds(p.latencyP95Ms)}</Td>
                  <Td className="hidden text-end tabular-nums md:table-cell">
                    {p.failureRate === null ? '—' : formatPercent(p.failureRate, locale)}
                  </Td>
                  <Td className="hidden text-end tabular-nums md:table-cell">{p.inFlight}</Td>
                  <Td className="text-end tabular-nums">
                    {`${p.minuteRequestsRemaining ?? '—'} / ${p.dayRequestsRemaining ?? '—'}`}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </>
      )}
    </Sheet>
  );
}

/** The capacity estimate for the saved configuration, loaded on request (it reads live counters). */
function EstimateSheet({ workshopId }: { workshopId: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<
    | { status: 'idle' | 'loading' }
    | { status: 'ready'; estimate: CapacityEstimate }
    | { status: 'error'; error: ApiRequestError }
  >({ status: 'idle' });
  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      setState({ status: 'ready', estimate: await workshopApi.estimateFor(workshopId) });
    } catch (caught) {
      setState({ status: 'error', error: toApiRequestError(caught) });
    }
  }, [workshopId]);
  return (
    <Sheet
      title={t('workshops.estimate.title')}
      actions={
        <Button size="sm" loading={state.status === 'loading'} onClick={() => void load()}>
          <RefreshCw aria-hidden="true" className="size-4" />
          {state.status === 'idle' ? t('workshops.estimate.show') : t('workshops.estimate.refresh')}
        </Button>
      }
      className="min-w-0"
    >
      {state.status === 'idle' && (
        <p className="p-4 text-sm text-ink-muted">{t('workshops.estimate.dashboardHint')}</p>
      )}
      {state.status === 'loading' && (
        <div className="p-4">
          <InlineSpinner label={t('workshops.estimate.loading')} />
        </div>
      )}
      {state.status === 'error' && (
        <div className="p-4">
          <ErrorState error={state.error} onRetry={() => void load()} />
        </div>
      )}
      {state.status === 'ready' && <CapacityPanel estimate={state.estimate} />}
    </Sheet>
  );
}
