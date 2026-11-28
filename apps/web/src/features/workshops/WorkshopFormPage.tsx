import { CalendarClock, ServerOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { WORKSHOP_LIMITS, WorkshopConfigSchema } from '@ngg/shared';
import type {
  AdmissionPolicy,
  CapacityEstimate,
  EvaluationTiming,
  Workshop,
  WorkshopConfig,
  WorkshopVersionOption,
} from '@ngg/shared';
import { Button } from '../../components/ui/Button';
import { Field, Select, TextInput } from '../../components/ui/Field';
import { BackLink, PageHeader, Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { EmptyState, ErrorState, InlineSpinner, SkeletonRows } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { toApiRequestError, workshopApi } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';
import { CapacityPanel } from './CapacityPanel';

interface FormState {
  name: string;
  versionId: string;
  expectedParticipants: string;
  maxSimultaneous: string;
  expectedDurationMinutes: string;
  maxTurns: string;
  admissionPolicy: AdmissionPolicy;
  admissionRatePerMinute: string;
  evaluationTiming: EvaluationTiming;
  startsAt: string;
  endsAt: string;
  requestBudget: string;
}

const POLICIES: readonly AdmissionPolicy[] = ['open', 'gradual', 'manual'];
const TIMINGS: readonly EvaluationTiming[] = ['after_dialogue', 'immediate', 'manual'];

/** `datetime-local` works in local time without a zone. */
function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
const fromLocalInput = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};

function emptyForm(): FormState {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 3 * 3_600_000);
  return {
    name: '',
    versionId: '',
    expectedParticipants: '20',
    maxSimultaneous: '8',
    expectedDurationMinutes: '15',
    maxTurns: '8',
    admissionPolicy: 'gradual',
    admissionRatePerMinute: '4',
    evaluationTiming: 'after_dialogue',
    startsAt: toLocalInput(start),
    endsAt: toLocalInput(end),
    requestBudget: '400',
  };
}

function formOf(workshop: Workshop): FormState {
  return {
    name: workshop.name,
    versionId: workshop.versionId,
    expectedParticipants: String(workshop.expectedParticipants),
    maxSimultaneous: String(workshop.maxSimultaneous),
    expectedDurationMinutes: String(workshop.expectedDurationMinutes),
    maxTurns: String(workshop.maxTurns),
    admissionPolicy: workshop.admissionPolicy,
    admissionRatePerMinute: String(workshop.admissionRatePerMinute),
    evaluationTiming: workshop.evaluationTiming,
    startsAt: toLocalInput(new Date(workshop.startsAt)),
    endsAt: toLocalInput(new Date(workshop.endsAt)),
    requestBudget: String(workshop.requestBudget),
  };
}

const configOf = (form: FormState) => ({
  name: form.name.trim(),
  versionId: form.versionId,
  expectedParticipants: Number(form.expectedParticipants),
  maxSimultaneous: Number(form.maxSimultaneous),
  expectedDurationMinutes: Number(form.expectedDurationMinutes),
  maxTurns: Number(form.maxTurns),
  admissionPolicy: form.admissionPolicy,
  admissionRatePerMinute: Number(form.admissionRatePerMinute),
  evaluationTiming: form.evaluationTiming,
  startsAt: fromLocalInput(form.startsAt),
  endsAt: fromLocalInput(form.endsAt),
  requestBudget: Number(form.requestBudget),
});

/** The facilitator's workshop configuration: new (`/workshops/new`) or before it opens (`/workshops/:id/edit`). */
export function WorkshopFormPage() {
  const { workshopId } = useParams();
  const { t } = useI18n();
  usePageTitle(workshopId ? t('workshops.form.editTitle') : t('workshops.form.newTitle'));
  const query = useApiQuery(`workshop-form:${workshopId ?? 'new'}`, async (signal) => {
    const [versions, workshop] = await Promise.all([
      workshopApi.versions(signal),
      workshopId ? workshopApi.get(workshopId, signal) : Promise.resolve(null),
    ]);
    return { versions: versions.versions, workshop };
  });

  const back = workshopId ? `/workshops/${workshopId}` : '/workshops';
  return (
    <>
      <BackLink to={back} className="-ms-2 mb-2">
        {workshopId ? t('workshops.dashboard.back') : t('workshops.back')}
      </BackLink>
      <PageHeader
        title={workshopId ? t('workshops.form.editTitle') : t('workshops.form.newTitle')}
        description={t('workshops.form.description')}
      />
      {query.status === 'loading' && (
        <Sheet>
          <SkeletonRows rows={6} label={t('common.loading')} />
        </Sheet>
      )}
      {query.status === 'error' &&
        (query.error.code === 'not_implemented' ? (
          <Sheet>
            <EmptyState
              icon={ServerOff}
              title={t('workshops.unavailableTitle')}
              description={t('workshops.unavailableBody')}
            />
          </Sheet>
        ) : (
          <Sheet>
            <div className="p-4">
              <ErrorState error={query.error} onRetry={query.reload} />
            </div>
          </Sheet>
        ))}
      {query.status === 'success' &&
        (query.data.versions.length === 0 ? (
          <Sheet>
            <EmptyState
              icon={CalendarClock}
              title={t('workshops.form.noVersionsTitle')}
              description={t('workshops.form.noVersions')}
            />
          </Sheet>
        ) : query.data.workshop && query.data.workshop.status !== 'planned' ? (
          <Notice tone="info">{t('workshops.form.lockedNotice')}</Notice>
        ) : (
          <WorkshopForm versions={query.data.versions} workshop={query.data.workshop} />
        ))}
    </>
  );
}

function WorkshopForm({
  versions,
  workshop,
}: {
  versions: readonly WorkshopVersionOption[];
  workshop: Workshop | null;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => (workshop ? formOf(workshop) : emptyForm()));
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [estimate, setEstimate] = useState<{
    key: string;
    result: CapacityEstimate | ApiRequestError;
  } | null>(null);

  const set =
    <K extends keyof FormState>(key: K) =>
    (value: FormState[K]) =>
      setForm((current) => ({ ...current, [key]: value }));
  const version = versions.find((v) => v.versionId === form.versionId) ?? null;
  const config = configOf(form);
  const parsed = WorkshopConfigSchema.safeParse(config);

  // Field messages: the shared schema decides; the version's own turn limit is checked here too.
  const issues = useMemo(() => {
    const map = new Map<string, string>();
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (map.has(key)) continue;
        const known = ['more_than_participants', 'before_start', 'too_long'].includes(
          issue.message,
        );
        map.set(
          key,
          known
            ? t(`workshops.form.errors.${issue.message as 'before_start'}`, {
                days: WORKSHOP_LIMITS.expiryDaysMax,
              })
            : key === 'name' || key === 'versionId'
              ? t('editor.validation.required')
              : t('workshops.form.errors.number'),
        );
      }
    }
    if (version && config.maxTurns > version.maxTurns) {
      map.set('maxTurns', t('workshops.form.errors.more_than_version', { max: version.maxTurns }));
    }
    return map;
  }, [parsed, version, config.maxTurns, t]);
  const shown = (key: keyof FormState) => (submitted ? issues.get(key) : undefined);

  // The estimate follows the form (debounced); only the planning fields matter.
  const estimateRequest = {
    versionId: config.versionId,
    expectedParticipants: config.expectedParticipants,
    maxSimultaneous: config.maxSimultaneous,
    expectedDurationMinutes: config.expectedDurationMinutes,
    maxTurns: config.maxTurns,
    evaluationTiming: config.evaluationTiming,
    requestBudget: config.requestBudget,
  };
  const estimateKey = JSON.stringify(estimateRequest);
  const estimable =
    version !== null &&
    [
      'versionId',
      'expectedParticipants',
      'maxSimultaneous',
      'expectedDurationMinutes',
      'maxTurns',
      'requestBudget',
    ].every((key) => !issues.has(key));
  useEffect(() => {
    if (!estimable) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      workshopApi
        .estimate(JSON.parse(estimateKey) as typeof estimateRequest, controller.signal)
        .then(
          (result) => setEstimate({ key: estimateKey, result }),
          (error: unknown) => {
            if (!controller.signal.aborted)
              setEstimate({ key: estimateKey, result: toApiRequestError(error) });
          },
        );
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // estimateRequest is fully described by estimateKey.
  }, [estimable, estimateKey]);
  const current = estimable && estimate?.key === estimateKey ? estimate.result : null;
  const suggestedBudget = current && !('code' in current) ? current.demand.totalRequests : null;

  async function submit() {
    setSubmitted(true);
    if (!parsed.success || issues.size > 0 || !version) return;
    setSaving(true);
    try {
      const body: WorkshopConfig = parsed.data;
      const saved = workshop
        ? await workshopApi.update(workshop.id, body)
        : await workshopApi.create({ organizationId: version.organizationId, config: body });
      toast({
        title: workshop ? t('workshops.form.saved') : t('workshops.form.created'),
        tone: 'info',
      });
      navigate(`/workshops/${saved.id}`);
    } catch (caught) {
      const failure = toApiRequestError(caught);
      toast({ title: t(`errors.${failure.code}`), tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  const numberField = (
    key: keyof FormState,
    label: string,
    hint: string | undefined,
    min: number,
    max: number,
  ) => (
    <Field label={label} {...(hint ? { hint } : {})} error={shown(key)}>
      {({ id, describedBy, invalid }) => (
        <TextInput
          id={id}
          aria-describedby={describedBy}
          invalid={invalid}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={form[key]}
          onChange={(event) => set(key)(event.target.value as never)}
          className="tabular-nums"
        />
      )}
    </Field>
  );

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Sheet title={t('workshops.form.settingsTitle')} className="min-w-0">
        <form
          noValidate
          className="space-y-8 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset className="space-y-4">
            <legend className="mb-3 text-sm font-semibold">
              {t('workshops.form.sections.basics')}
            </legend>
            <Field label={t('workshops.form.name')} error={shown('name')}>
              {({ id, describedBy, invalid }) => (
                <TextInput
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  maxLength={WORKSHOP_LIMITS.nameMax}
                  value={form.name}
                  onChange={(event) => set('name')(event.target.value)}
                />
              )}
            </Field>
            <Field
              label={t('workshops.form.version')}
              hint={t('workshops.form.versionHint')}
              error={shown('versionId')}
            >
              {({ id, describedBy, invalid }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  value={form.versionId}
                  onChange={(event) => set('versionId')(event.target.value)}
                >
                  <option value="">{t('workshops.form.versionPlaceholder')}</option>
                  {versions.map((v) => (
                    <option key={v.versionId} value={v.versionId}>
                      {t('workshops.form.versionOption', {
                        title: v.simulationTitle,
                        version: v.version,
                      })}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold">
              {t('workshops.form.sections.participants')}
            </legend>
            {numberField(
              'expectedParticipants',
              t('workshops.form.expectedParticipants'),
              t('workshops.form.expectedHint'),
              1,
              WORKSHOP_LIMITS.participantsMax,
            )}
            {numberField(
              'maxSimultaneous',
              t('workshops.form.maxSimultaneous'),
              t('workshops.form.simultaneousHint'),
              1,
              WORKSHOP_LIMITS.simultaneousMax,
            )}
            {numberField(
              'expectedDurationMinutes',
              t('workshops.form.duration'),
              undefined,
              WORKSHOP_LIMITS.durationMin,
              WORKSHOP_LIMITS.durationMax,
            )}
            {numberField(
              'maxTurns',
              t('workshops.form.maxTurns'),
              version ? t('workshops.form.maxTurnsHint', { max: version.maxTurns }) : undefined,
              WORKSHOP_LIMITS.turnsMin,
              version?.maxTurns ?? WORKSHOP_LIMITS.turnsMax,
            )}
          </fieldset>

          <fieldset className="space-y-4">
            <legend className="mb-3 text-sm font-semibold">
              {t('workshops.form.sections.admission')}
            </legend>
            <Field
              label={t('workshops.form.policy')}
              hint={t(`workshops.form.policyHints.${form.admissionPolicy}`)}
            >
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={form.admissionPolicy}
                  onChange={(event) =>
                    set('admissionPolicy')(event.target.value as AdmissionPolicy)
                  }
                >
                  {POLICIES.map((policy) => (
                    <option key={policy} value={policy}>
                      {t(`workshops.form.policies.${policy}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {form.admissionPolicy === 'gradual' &&
              numberField(
                'admissionRatePerMinute',
                t('workshops.form.rate'),
                t('workshops.form.rateHint'),
                1,
                WORKSHOP_LIMITS.rateMax,
              )}
          </fieldset>

          <fieldset className="space-y-4">
            <legend className="mb-3 text-sm font-semibold">
              {t('workshops.form.sections.feedback')}
            </legend>
            <Field
              label={t('workshops.form.timing')}
              hint={t(`workshops.form.timingHints.${form.evaluationTiming}`)}
            >
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={form.evaluationTiming}
                  onChange={(event) =>
                    set('evaluationTiming')(event.target.value as EvaluationTiming)
                  }
                >
                  {TIMINGS.map((timing) => (
                    <option key={timing} value={timing}>
                      {t(`workshops.form.timings.${timing}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold">
              {t('workshops.form.sections.schedule')}
            </legend>
            <Field label={t('workshops.form.startsAt')} error={shown('startsAt')}>
              {({ id, describedBy, invalid }) => (
                <TextInput
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(event) => set('startsAt')(event.target.value)}
                />
              )}
            </Field>
            <Field
              label={t('workshops.form.endsAt')}
              hint={t('workshops.form.endsHint')}
              error={shown('endsAt')}
            >
              {({ id, describedBy, invalid }) => (
                <TextInput
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  type="datetime-local"
                  value={form.endsAt}
                  onChange={(event) => set('endsAt')(event.target.value)}
                />
              )}
            </Field>
            <div className="sm:col-span-2">
              <Field
                label={t('workshops.form.budget')}
                hint={t('workshops.form.budgetHint')}
                error={shown('requestBudget')}
                aside={
                  suggestedBudget !== null && String(suggestedBudget) !== form.requestBudget ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        set('requestBudget')(
                          String(
                            Math.min(
                              WORKSHOP_LIMITS.budgetMax,
                              Math.max(WORKSHOP_LIMITS.budgetMin, suggestedBudget),
                            ),
                          ),
                        )
                      }
                    >
                      {t('workshops.form.useEstimate', { count: suggestedBudget })}
                    </Button>
                  ) : undefined
                }
              >
                {({ id, describedBy, invalid }) => (
                  <TextInput
                    id={id}
                    aria-describedby={describedBy}
                    invalid={invalid}
                    type="number"
                    inputMode="numeric"
                    min={WORKSHOP_LIMITS.budgetMin}
                    max={WORKSHOP_LIMITS.budgetMax}
                    value={form.requestBudget}
                    onChange={(event) => set('requestBudget')(event.target.value)}
                    className="tabular-nums"
                  />
                )}
              </Field>
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-2 border-t border-rule pt-4">
            <Button type="submit" variant="primary" loading={saving}>
              {workshop ? t('workshops.form.save') : t('workshops.form.create')}
            </Button>
          </div>
        </form>
      </Sheet>

      <Sheet as="aside" title={t('workshops.estimate.title')} className="min-w-0 self-start">
        {!estimable && (
          <p className="p-4 text-sm text-ink-muted">{t('workshops.estimate.needsConfig')}</p>
        )}
        {estimable && current === null && (
          <div className="p-4">
            <InlineSpinner label={t('workshops.estimate.loading')} />
          </div>
        )}
        {current !== null &&
          ('code' in current ? (
            <div className="p-4">
              <ErrorState error={current} />
            </div>
          ) : (
            <CapacityPanel estimate={current} />
          ))}
      </Sheet>
    </div>
  );
}
