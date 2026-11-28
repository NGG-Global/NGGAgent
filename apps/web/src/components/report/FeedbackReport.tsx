import { BadgeCheck, CircleCheck, Quote, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ConversationMessage, EvaluationResponse } from '@ngg/shared';
import { MeterList } from '../charts/MeterList';
import { Transcript } from '../conversation/Transcript';
import { utteranceId } from '../conversation/utterance';
import { Badge } from '../ui/Badge';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';
import { isolateLtr } from '../../lib/format';

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type Cited = { key: string; n: number } | null;

/** A score on the rubric's scale as a 0-100 bar length. */
function percentOf(score: number, scale: { min: number; max: number }): number {
  return scale.max > scale.min ? ((score - scale.min) / (scale.max - scale.min)) * 100 : 0;
}

/**
 * The feedback report body (Phase 8), shared by the participant report and the creator's
 * review screen. It shows only what the report contains: learner-safe data, no reviewer names
 * or reasons. Every quotation is a verified excerpt of a numbered participant message and can
 * be opened in the transcript beside it.
 */
export function FeedbackReport({
  report,
  transcript,
  characterName,
  header,
  footer,
  embedded = false,
}: {
  report: EvaluationResponse;
  transcript: readonly ConversationMessage[];
  characterName: string;
  /** Shown above the overall result (e.g. a simulated-feedback notice). */
  header?: ReactNode;
  /** Shown after the report sections (e.g. the practise-again prompt). */
  footer?: ReactNode;
  /** Inside a sheet: rules instead of boxes, so no container is nested in another. */
  embedded?: boolean;
}) {
  const { t } = useI18n();
  const [cited, setCited] = useState<Cited>(null);
  const scored = report.mode === 'scored';

  function cite(key: string, n: number) {
    setCited({ key, n });
    // From lg the transcript is beside the report and scrolls to the turn; below that the
    // turn is shown in place, so the page does not jump.
    const beside =
      typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1024px)').matches;
    if (!beside) return;
    window.requestAnimationFrame(() => {
      document.getElementById(utteranceId(n))?.scrollIntoView({
        block: 'nearest',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    });
  }

  const excerpts = (key: string, items: readonly { n: number; quote: string }[]) =>
    items.length > 0 && (
      <Excerpts
        items={items}
        activeKey={key}
        cited={cited}
        onCite={cite}
        transcript={transcript}
        characterName={characterName}
      />
    );

  return (
    <div className="space-y-8">
      {header}
      <Overall report={report} />

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-8">
          <section aria-labelledby="report-criteria">
            <h2 id="report-criteria" className="text-base">
              {t('participant.report.criteriaTitle')}
            </h2>
            <MeterList
              label={t('participant.report.criteriaTitle')}
              target={scored ? (report.overall.passingScore ?? undefined) : undefined}
              emphasisId={cited?.key ?? null}
              rows={report.criteria.map((criterion) => {
                const assessed = criterion.status === 'assessed';
                const value =
                  assessed && scored && criterion.score !== null
                    ? percentOf(criterion.score, report.scale)
                    : null;
                return {
                  id: criterion.criterionId,
                  label: criterion.label,
                  value,
                  display:
                    criterion.score !== null
                      ? t('participant.report.scoreOf', {
                          score: isolateLtr(String(criterion.score)),
                          max: isolateLtr(String(report.scale.max)),
                        })
                      : undefined,
                  status: !assessed ? (
                    <Badge tone="neutral" dot={false}>
                      {t('participant.report.notAssessable')}
                    </Badge>
                  ) : undefined,
                  detail: (
                    <div className="space-y-2 text-sm leading-6">
                      {/* The assessor's own explanation says what was missing; the general
                          reason is shown when there is none (and always for removed quotes). */}
                      {criterion.status === 'not_assessable' &&
                        criterion.notAssessableReason &&
                        (!criterion.explanation ||
                          criterion.notAssessableReason === 'unverified_evidence') && (
                          <p className="text-ink-muted">
                            {t(`participant.report.reasons.${criterion.notAssessableReason}`)}
                          </p>
                        )}
                      {criterion.explanation && (
                        <p className="max-w-[65ch]">{criterion.explanation}</p>
                      )}
                      {excerpts(criterion.criterionId, criterion.excerpts)}
                      {criterion.reviewed && (
                        <p className="flex items-center gap-1.5 text-meta text-ink-muted">
                          <BadgeCheck aria-hidden="true" className="size-3.5 text-plum-500" />
                          {t('participant.report.criterionReviewed')}
                        </p>
                      )}
                    </div>
                  ),
                };
              })}
            />
          </section>

          {report.criticalMistakes.length > 0 && (
            <section
              aria-labelledby="report-mistakes"
              className="rounded-sheet border border-danger-rule bg-danger-bg/40 p-4"
            >
              <h2 id="report-mistakes" className="flex items-center gap-2 text-base">
                <TriangleAlert aria-hidden="true" className="size-4 text-danger" />
                {t('participant.report.mistakesTitle')}
              </h2>
              <p className="mt-1 text-meta text-ink-muted">
                {t('participant.report.mistakesBody')}
              </p>
              <ul className="mt-3 space-y-3 text-sm leading-6">
                {report.criticalMistakes.map((mistake) => (
                  <li key={mistake.mistakeId}>
                    <p className="font-medium">{mistake.description}</p>
                    {excerpts(`mistake:${mistake.mistakeId}`, mistake.excerpts)}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(report.strengths.length > 0 || report.improvements.length > 0) && (
            <section className="grid gap-6 border-t border-rule pt-6 sm:grid-cols-2">
              {[
                { title: t('participant.report.strengths'), items: report.strengths },
                { title: t('participant.report.improvements'), items: report.improvements },
              ].map((group) => (
                <div key={group.title}>
                  <h2 className="text-base">{group.title}</h2>
                  {group.items.length === 0 ? (
                    <p className="mt-2 text-sm text-ink-muted">—</p>
                  ) : (
                    <Bullets items={group.items} />
                  )}
                </div>
              ))}
            </section>
          )}

          {report.alternatives.length > 0 && (
            <section aria-labelledby="report-alternatives" className="border-t border-rule pt-6">
              <h2 id="report-alternatives" className="text-base">
                {t('participant.report.alternativesTitle')}
              </h2>
              <ol
                className={cn(
                  'mt-3 divide-y divide-rule',
                  embedded ? 'border-y border-rule' : 'rounded-sheet border border-rule',
                )}
              >
                {report.alternatives.map((alternative, index) => (
                  <li
                    key={`${alternative.n}-${index}`}
                    className={cn('grid gap-3 sm:grid-cols-2', embedded ? 'py-4' : 'p-4')}
                  >
                    <div>
                      <p className="text-meta font-medium text-ink-muted">
                        {t('participant.report.alternativeSaid')}
                      </p>
                      <blockquote className="mt-1 text-sm leading-6 text-ink-muted">
                        <span className="me-1.5">
                          <CitationPill
                            n={alternative.n}
                            active={cited?.key === `alt:${index}` && cited.n === alternative.n}
                            onClick={() => cite(`alt:${index}`, alternative.n)}
                          />
                        </span>
                        “{alternative.original}”
                      </blockquote>
                    </div>
                    <div>
                      <p className="text-meta font-medium text-ink-muted">
                        {t('participant.report.alternativeTry')}
                      </p>
                      <p className="mt-1 text-sm font-medium leading-6 text-ink">
                        “{alternative.suggested}”
                      </p>
                      {alternative.reason && (
                        <p className="mt-1 text-meta leading-5 text-ink-muted">
                          {alternative.reason}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {report.nextSteps.length > 0 && (
            <section aria-labelledby="report-next" className="border-t border-rule pt-6">
              <h2 id="report-next" className="text-base">
                {t('participant.report.nextStepsTitle')}
              </h2>
              <ol className="mt-3 space-y-2 text-sm leading-6">
                {report.nextSteps.map((step, index) => (
                  <li key={step} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2">
                    <span className="mt-0.5 grid size-5 place-items-center rounded-full bg-plum-50 text-meta font-semibold tabular-nums text-plum-700">
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section aria-labelledby="report-limits" className="border-t border-rule pt-6">
            <h2 id="report-limits" className="text-base">
              {t('participant.report.limitationsTitle')}
            </h2>
            {(report.evidenceRemoved || report.limitations.length > 0) && (
              <Bullets
                items={[
                  ...(report.evidenceRemoved ? [t('participant.report.evidenceRemoved')] : []),
                  ...report.limitations,
                ]}
              />
            )}
            <p className="mt-3 max-w-[65ch] text-meta leading-5 text-ink-muted">
              {t('participant.report.disclaimer')}
            </p>
          </section>

          {footer}
        </div>

        <aside aria-labelledby="report-transcript" className="lg:sticky lg:top-6">
          <div
            className={cn(
              'overflow-hidden',
              embedded
                ? 'border-t border-rule lg:border-s lg:border-t-0'
                : 'rounded-sheet border border-rule',
            )}
          >
            <h2
              id="report-transcript"
              className="border-b border-rule bg-canvas/60 px-4 py-3 text-[15px]"
            >
              {t('conversation.transcript')}
            </h2>
            <Transcript
              label={t('conversation.transcript')}
              messages={transcript}
              characterName={characterName}
              highlighted={cited?.n ?? null}
              className="max-h-[70dvh] print:max-h-none"
            />
          </div>
        </aside>
      </div>
    </div>
  );
}

function Overall({ report }: { report: EvaluationResponse }) {
  const { t } = useI18n();
  const { overall } = report;
  const coverage = t('participant.report.coverage', {
    assessed: overall.assessedCriteria,
    total: overall.totalCriteria,
  });
  const scoredResult = report.mode === 'scored' && overall.status === 'assessed';
  return (
    <section
      aria-label={t('participant.report.overall')}
      className="grid gap-6 border-y border-rule py-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center"
    >
      {scoredResult && overall.score !== null ? (
        <div className="flex items-end gap-4">
          <div>
            <p className="text-meta text-ink-muted">{t('participant.report.overall')}</p>
            <p
              className="text-5xl font-semibold leading-[56px] text-ink"
              data-testid="overall-score"
            >
              {overall.score}
            </p>
            <p className="text-meta text-ink-muted">{t('participant.report.overallScale')}</p>
          </div>
          <div className="space-y-1 pb-1">
            {overall.passed !== null && (
              <Badge tone={overall.passed ? 'success' : 'warning'} dot={false}>
                {overall.passed ? (
                  <CircleCheck aria-hidden="true" className="size-3.5" />
                ) : (
                  <TriangleAlert aria-hidden="true" className="size-3.5" />
                )}
                {overall.passed
                  ? t('participant.report.passed')
                  : t('participant.report.notPassed')}
              </Badge>
            )}
            {overall.passingScore !== null && (
              <p className="text-meta tabular-nums text-ink-muted">
                {t('participant.report.target', { score: overall.passingScore })}
              </p>
            )}
            <p className="text-meta tabular-nums text-ink-muted">{coverage}</p>
          </div>
        </div>
      ) : overall.status === 'insufficient_evidence' ? (
        <div className="max-w-[22rem]">
          <p className="text-base font-semibold" data-testid="overall-insufficient">
            {t('participant.report.insufficientTitle')}
          </p>
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            {t('participant.report.insufficientBody')}
          </p>
          <p className="mt-1 text-meta tabular-nums text-ink-muted">{coverage}</p>
        </div>
      ) : (
        <div className="space-y-1">
          <Badge tone="info" dot={false}>
            {t('participant.report.qualitative')}
          </Badge>
          <p className="text-meta tabular-nums text-ink-muted">{coverage}</p>
        </div>
      )}
      <div className="space-y-3 sm:border-s sm:border-rule sm:ps-6">
        <p className="max-w-[65ch] text-[15px] leading-7">{report.summary}</p>
        {report.review && (
          <p className="flex items-center gap-1.5 text-meta text-ink-muted">
            <BadgeCheck aria-hidden="true" className="size-4 text-plum-500" />
            {t('participant.report.reviewed')}
          </p>
        )}
      </div>
    </section>
  );
}

function Bullets({ items }: { items: readonly string[] }) {
  return (
    <ul className="mt-2 space-y-2 text-sm leading-6">
      {items.map((item) => (
        <li key={item} className="flex gap-2">
          <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-plum-300" />
          {item}
        </li>
      ))}
    </ul>
  );
}

function CitationPill({ n, active, onClick }: { n: number; active: boolean; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t('participant.report.citationAria', { n })}
      aria-pressed={active}
      data-print-hide
      className={cn(
        'inline-flex h-6 items-center rounded-full px-2 align-middle text-meta font-medium tabular-nums ring-1 ring-inset transition-colors duration-150',
        active
          ? 'bg-accent text-white ring-accent'
          : 'bg-highlight text-magenta-700 ring-highlight-rule hover:bg-magenta-100',
      )}
    >
      {t('participant.report.citation', { n })}
    </button>
  );
}

/** Verified quotations, each with its turn, and the cited turn in place below lg. */
function Excerpts({
  items,
  activeKey,
  cited,
  onCite,
  transcript,
  characterName,
}: {
  items: readonly { n: number; quote: string }[];
  activeKey: string;
  cited: Cited;
  onCite: (key: string, n: number) => void;
  transcript: readonly ConversationMessage[];
  characterName: string;
}) {
  const { t } = useI18n();
  const open = cited?.key === activeKey ? cited : null;
  const message = open ? transcript[open.n - 1] : undefined;
  return (
    <div>
      <p className="sr-only">{t('participant.report.fromConversation')}</p>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={`${item.n}:${item.quote}`} className="flex items-start gap-2">
            <Quote aria-hidden="true" className="mt-1 size-3.5 shrink-0 text-plum-300" />
            <span className="min-w-0">
              <span className="text-ink">“{item.quote}”</span>{' '}
              <CitationPill
                n={item.n}
                active={open?.n === item.n}
                onClick={() => onCite(activeKey, item.n)}
              />
            </span>
          </li>
        ))}
      </ul>
      {open && message && (
        <figure
          aria-live="polite"
          aria-label={t('participant.report.citation', { n: open.n })}
          className="mt-2 grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 rounded-control bg-highlight px-3 py-2 ring-1 ring-inset ring-highlight-rule lg:hidden"
        >
          <span className="mt-0.5 grid size-6 place-items-center rounded-full bg-accent text-meta font-medium tabular-nums text-white">
            {open.n}
          </span>
          <blockquote className="min-w-0">
            <p className="text-meta font-semibold text-plum-700">
              {message.role === 'learner' ? t('conversation.learner') : characterName}
            </p>
            <p className="whitespace-pre-wrap leading-6">{message.content}</p>
          </blockquote>
        </figure>
      )}
    </div>
  );
}
