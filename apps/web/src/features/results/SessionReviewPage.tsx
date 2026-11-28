import { CircleAlert, ClipboardPen, MessageSquareQuote } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { EVALUATION_LIMITS } from '@ngg/shared';
import type {
  EvaluationResponse,
  ReviewChange,
  ReviewRequest,
  SessionEvaluationDetail,
} from '@ngg/shared';
import { FeedbackReport } from '../../components/report/FeedbackReport';
import { Button } from '../../components/ui/Button';
import { Disclosure } from '../../components/ui/Disclosure';
import { CharacterCount, Field, Select, TextArea } from '../../components/ui/Field';
import { BackLink, PageHeader, Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { EmptyState, ErrorState, InlineSpinner, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { studioApi, toApiRequestError } from '../../lib/api';
import { formatDateTime, isolateLtr } from '../../lib/format';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';

const remote = studioApi('/api/studio');
const MAX_WAIT_MS = 60_000;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });

/**
 * One participant session for creators (Phase 8): the feedback report as the participant sees
 * it, the transcript, and authorised human review with its history. A review never edits the
 * quotations; it changes a criterion's assessment, score or explanation, or the summary, with a
 * required reason, and the server recalculates the overall result.
 */
export function SessionReviewPage() {
  const { t } = useI18n();
  const { sessionId = '' } = useParams();
  usePageTitle(t('review.title'));
  const query = useApiQuery(`review:${sessionId}`, (signal) =>
    remote.sessionEvaluation(sessionId, signal),
  );
  const [detail, setDetail] = useState<SessionEvaluationDetail | null>(null);
  const current = detail ?? (query.status === 'success' ? query.data : null);

  if (!current) {
    return (
      <>
        <PageHeader title={t('review.title')} />
        {query.status === 'error' ? (
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : (
          <SkeletonRows rows={5} label={t('common.loading')} />
        )}
      </>
    );
  }
  return (
    <SessionReview
      key={`${current.session.sessionId}:${current.session.evaluation.reviewRevision}`}
      detail={current}
      onChange={setDetail}
      reload={async () => setDetail(await remote.sessionEvaluation(sessionId))}
    />
  );
}

function SessionReview({
  detail,
  onChange,
  reload,
}: {
  detail: SessionEvaluationDetail;
  onChange: (next: SessionEvaluationDetail) => void;
  reload: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const { session, report } = detail;
  const [editing, setEditing] = useState(false);
  const transcript = detail.transcript.map((m) => ({ role: m.role, content: m.content }));

  return (
    <>
      <BackLink to={`/simulations/${detail.simulationId}/results`} className="-ms-2 mb-2">
        {t('review.back')}
      </BackLink>
      <PageHeader
        title={t('review.title')}
        description={[
          detail.simulationTitle,
          t('review.meta', {
            version: session.version,
            date: formatDateTime(session.startedAt, locale),
          }),
          t('review.participant', { name: session.participant ?? t('results.anonymous') }),
        ].join(' · ')}
        actions={
          report && detail.canReview && !editing ? (
            <Button onClick={() => setEditing(true)}>
              <ClipboardPen aria-hidden="true" className="size-4" />
              {t('review.edit')}
            </Button>
          ) : undefined
        }
      />

      <div className="space-y-6">
        {detail.flaggedMessages.length > 0 && (
          <Notice tone="warning">
            {t('review.flagged', {
              list: isolateLtr(detail.flaggedMessages.join(', ')),
            })}
          </Notice>
        )}

        {report && editing && (
          <ReviewForm
            detail={detail}
            report={report}
            onCancel={() => setEditing(false)}
            onSaved={(next) => {
              setEditing(false);
              onChange(next);
            }}
            onConflict={reload}
          />
        )}

        {report ? (
          <Sheet bodyClassName="p-4 sm:p-6">
            <FeedbackReport
              report={report}
              transcript={transcript}
              characterName={detail.characterName}
              embedded
              header={
                report.generation.simulated && (
                  <Notice tone="sample">{t('review.simulated')}</Notice>
                )
              }
            />
            <p className="mt-6 border-t border-rule pt-3 text-meta text-ink-subtle">
              {t('review.evaluator', { version: isolateLtr(report.evaluatorVersion) })}
            </p>
          </Sheet>
        ) : (
          <PrepareFeedback detail={detail} onReady={() => void reload()} />
        )}

        {report && <ReviewHistory detail={detail} />}
      </div>
    </>
  );
}

/** Produces the feedback for a finished session (queued like any evaluation). */
function PrepareFeedback({
  detail,
  onReady,
}: {
  detail: SessionEvaluationDetail;
  onReady: () => void;
}) {
  const { t } = useI18n();
  const { session } = detail;
  const [state, setState] = useState<'idle' | 'pending' | 'failed'>('idle');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const hasMessages = detail.transcript.some((m) => m.role === 'learner');
  const blocked = session.transcriptRemoved
    ? t('review.removedBody')
    : session.status === 'active'
      ? t('review.activeBody')
      : !hasMessages
        ? t('review.emptyBody')
        : null;

  async function prepare(retry: boolean) {
    if (controller.current) return;
    const own = new AbortController();
    controller.current = own;
    setState('pending');
    let again = retry;
    try {
      for (;;) {
        const result = await remote.evaluateSession(session.sessionId, {
          retry: again,
          signal: own.signal,
        });
        again = false;
        if (!('status' in result)) {
          onReady();
          return;
        }
        await sleep(Math.min(MAX_WAIT_MS, Math.max(2000, result.retryAfterMs)), own.signal);
      }
    } catch {
      if (!own.signal.aborted) setState('failed');
    } finally {
      if (controller.current === own) controller.current = null;
    }
  }

  return (
    <Sheet>
      {blocked ? (
        <EmptyState icon={MessageSquareQuote} title={t('review.title')} description={blocked} />
      ) : state === 'pending' ? (
        <div className="space-y-2 px-6 py-12 text-center">
          <p className="text-[15px] font-semibold">{t('review.pendingTitle')}</p>
          <p className="mx-auto max-w-md text-sm text-ink-muted">{t('review.pendingBody')}</p>
          <div className="pt-2">
            <InlineSpinner label={t('common.loading')} />
          </div>
        </div>
      ) : state === 'failed' ? (
        <EmptyState
          icon={CircleAlert}
          title={t('review.failedTitle')}
          description={t('review.failedBody')}
          action={
            <Button variant="primary" onClick={() => void prepare(true)}>
              {t('review.retry')}
            </Button>
          }
        />
      ) : (
        <EmptyState
          icon={MessageSquareQuote}
          title={t('review.prepare')}
          description={t('review.prepareBody')}
          action={
            <Button variant="primary" onClick={() => void prepare(false)}>
              {t('review.prepare')}
            </Button>
          }
        />
      )}
    </Sheet>
  );
}

type Draft = Record<
  string,
  { status: 'assessed' | 'not_assessable'; score: number | null; explanation: string }
>;

function ReviewForm({
  detail,
  report,
  onCancel,
  onSaved,
  onConflict,
}: {
  detail: SessionEvaluationDetail;
  report: EvaluationResponse;
  onCancel: () => void;
  onSaved: (next: SessionEvaluationDetail) => void;
  onConflict: () => Promise<void>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const scored = report.mode === 'scored';
  const { min, max } = report.scale;
  const [draft, setDraft] = useState<Draft>(() =>
    Object.fromEntries(
      report.criteria.map((c) => [
        c.criterionId,
        { status: c.status, score: c.score, explanation: c.explanation },
      ]),
    ),
  );
  const [summary, setSummary] = useState(report.summary);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scores = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const range = isolateLtr(`${min}–${max}`);

  const changed = report.criteria.filter((c) => {
    const d = draft[c.criterionId];
    return d && (d.status !== c.status || d.score !== c.score || d.explanation !== c.explanation);
  });
  const missingScore = changed.some((c) => {
    const d = draft[c.criterionId];
    return scored && d?.status === 'assessed' && d.score === null;
  });
  const canSave =
    (changed.length > 0 || summary.trim() !== report.summary) &&
    reason.trim().length >= 3 &&
    !missingScore;

  async function save() {
    setSaving(true);
    setError(null);
    const body: ReviewRequest = {
      baseRevision: detail.session.evaluation.reviewRevision,
      reason: reason.trim(),
      criteria: changed.map((c) => {
        const d = draft[c.criterionId] ?? { status: c.status, score: c.score, explanation: '' };
        return {
          criterionId: c.criterionId,
          status: d.status,
          score: d.status === 'assessed' && scored ? d.score : null,
          explanation: d.explanation.trim(),
        };
      }),
      ...(summary.trim() !== report.summary ? { summary: summary.trim() } : {}),
    };
    try {
      const next = await remote.reviewSession(detail.session.sessionId, body);
      toast({ title: t('review.form.saved'), tone: 'success' });
      onSaved(next);
    } catch (caught) {
      const failure = toApiRequestError(caught);
      if (failure.code === 'conflict') {
        setError(t('review.form.conflict'));
        await onConflict();
      } else {
        setError(t(`errors.${failure.code}`));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet title={t('review.form.title')} bodyClassName="space-y-5 p-4 sm:p-5">
      <p className="max-w-[65ch] text-meta text-ink-muted">{t('review.form.hint')}</p>
      {error && <Notice tone="error">{error}</Notice>}
      <ol className="divide-y divide-rule border-y border-rule">
        {report.criteria.map((criterion) => {
          const d = draft[criterion.criterionId];
          if (!d) return null;
          const set = (patch: Partial<Draft[string]>) =>
            setDraft((all) => ({ ...all, [criterion.criterionId]: { ...d, ...patch } }));
          return (
            <li key={criterion.criterionId} className="space-y-3 py-4">
              <p className="text-sm font-semibold">{criterion.label}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('review.form.status')}>
                  {({ id }) => (
                    <Select
                      id={id}
                      value={d.status}
                      onChange={(event) =>
                        set({
                          status: event.target.value as Draft[string]['status'],
                          score: event.target.value === 'assessed' ? d.score : null,
                        })
                      }
                    >
                      <option value="assessed">{t('review.form.assessed')}</option>
                      <option value="not_assessable">{t('review.form.notAssessable')}</option>
                    </Select>
                  )}
                </Field>
                {scored && d.status === 'assessed' && (
                  <Field label={t('review.form.score', { range })}>
                    {({ id }) => (
                      <Select
                        id={id}
                        value={d.score === null ? '' : String(d.score)}
                        className="tabular-nums"
                        onChange={(event) =>
                          set({
                            score: event.target.value === '' ? null : Number(event.target.value),
                          })
                        }
                      >
                        <option value="">—</option>
                        {scores.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}
              </div>
              <Field
                label={t('review.form.explanation')}
                aside={<CharacterCount value={d.explanation} max={EVALUATION_LIMITS.text} />}
              >
                {({ id }) => (
                  <TextArea
                    id={id}
                    rows={2}
                    className="min-h-16"
                    maxLength={EVALUATION_LIMITS.text}
                    value={d.explanation}
                    onChange={(event) => set({ explanation: event.target.value })}
                  />
                )}
              </Field>
            </li>
          );
        })}
      </ol>
      <Field label={t('review.form.summary')}>
        {({ id }) => (
          <TextArea
            id={id}
            rows={3}
            maxLength={2000}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
          />
        )}
      </Field>
      <Field
        label={t('review.form.reason')}
        hint={t('review.form.reasonHint')}
        aside={<CharacterCount value={reason} max={1000} />}
      >
        {({ id, describedBy }) => (
          <TextArea
            id={id}
            rows={2}
            className="min-h-16"
            maxLength={1000}
            aria-describedby={describedBy}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={saving}>
          {t('review.form.cancel')}
        </Button>
        <Button variant="primary" onClick={() => void save()} disabled={!canSave} loading={saving}>
          {t('review.form.submit')}
        </Button>
      </div>
    </Sheet>
  );
}

function ReviewHistory({ detail }: { detail: SessionEvaluationDetail }) {
  const { t, locale } = useI18n();
  const labels = new Map(detail.rubric.criteria.map((c) => [c.id, c.label]));
  const value = (change: ReviewChange, side: 'from' | 'to') => {
    const raw = change[side];
    if (raw === null || raw === '') return t('review.history.empty_value');
    if (change.field === 'status' && (raw === 'assessed' || raw === 'not_assessable')) {
      return t(`review.history.statusValues.${raw}`);
    }
    return typeof raw === 'number' ? isolateLtr(String(raw)) : `“${raw}”`;
  };
  return (
    <Sheet title={t('review.history.title')} bodyClassName="divide-y divide-rule">
      {detail.reviews.length === 0 ? (
        <p className="px-4 py-3 text-sm text-ink-muted">{t('review.history.empty')}</p>
      ) : (
        detail.reviews.map((entry) => (
          <article key={entry.revision} className="space-y-2 px-4 py-3">
            <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
              <span className="font-semibold">
                {t('review.history.revision', { revision: entry.revision })}
              </span>
              <span className="text-meta text-ink-muted">
                {t('review.history.by', {
                  name: entry.reviewer ?? t('review.history.unknown'),
                  date: formatDateTime(entry.createdAt, locale),
                })}
              </span>
            </p>
            <p className="max-w-[65ch] text-sm leading-6">{entry.reason}</p>
            <ul className="space-y-1 text-meta leading-5 text-ink-muted">
              {entry.changes.map((change, index) => (
                <li
                  key={`${change.criterionId ?? 'summary'}-${change.field}-${index}`}
                  className="line-clamp-3"
                >
                  <span className="font-medium text-ink">
                    {change.criterionId
                      ? `${labels.get(change.criterionId) ?? change.criterionId} · `
                      : ''}
                    {t(`review.history.fields.${change.field}`)}:
                  </span>{' '}
                  <span>
                    {value(change, 'from')} ← {value(change, 'to')}
                  </span>
                </li>
              ))}
            </ul>
          </article>
        ))
      )}
      {detail.originalReport && (
        <div className="px-4 py-3">
          <Disclosure topic={t('review.original')}>
            <p className="mb-2 text-meta text-ink-muted">{t('review.originalHint')}</p>
            <Table label={t('review.original')}>
              <THead>
                <Th>{t('participant.report.criteriaTitle')}</Th>
                <Th>{t('review.form.status')}</Th>
                <Th>{t('review.history.fields.score')}</Th>
              </THead>
              <tbody>
                {detail.originalReport.criteria.map((criterion) => (
                  <Tr key={criterion.criterionId}>
                    <Td>{criterion.label}</Td>
                    <Td className="text-ink-muted">
                      {t(`review.history.statusValues.${criterion.status}`)}
                    </Td>
                    <Td className="tabular-nums">{criterion.score ?? '—'}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Disclosure>
        </div>
      )}
    </Sheet>
  );
}
