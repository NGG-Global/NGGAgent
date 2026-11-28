import { CircleCheck, MessageSquareQuote, Printer, RotateCcw, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { MeterList } from '../../components/charts/MeterList';
import { Transcript } from '../../components/conversation/Transcript';
import { utteranceId } from '../../components/conversation/utterance';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Notice } from '../../components/ui/Notice';
import { EmptyState } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';
import { usePageTitle } from '../../lib/use-page-title';
import { useParticipantSession } from './session-context';

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The cited turn, shown in place under its criterion on narrow screens, where the transcript sits
 * below the report. From lg up the transcript is beside the criteria and is the single target.
 */
function CitedTurn({ n, speaker, text }: { n: number; speaker: string; text: string }) {
  const { t } = useI18n();
  return (
    <figure
      aria-live="polite"
      aria-label={t('participant.report.citation', { n })}
      className="mt-2 grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 rounded-control bg-highlight px-3 py-2 ring-1 ring-inset ring-highlight-rule lg:hidden"
    >
      <span className="mt-0.5 grid size-6 place-items-center rounded-full bg-accent text-meta font-medium tabular-nums text-white">
        {n}
      </span>
      <blockquote className="min-w-0">
        <p className="text-meta font-semibold text-plum-700">{speaker}</p>
        <p className="whitespace-pre-wrap leading-6">{text}</p>
      </blockquote>
    </figure>
  );
}

export function ReportPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { simulation, transcript, evaluation, restart, canRestart } = useParticipantSession();
  usePageTitle(`${t('participant.report.title')} · ${simulation.title}`);
  const [cited, setCited] = useState<{ criterionId: string; n: number } | null>(null);

  if (!evaluation) {
    return (
      <EmptyState
        icon={MessageSquareQuote}
        title={t('participant.report.missingTitle')}
        description={t('participant.report.missingDescription')}
        action={
          <Button asChild variant="primary">
            <Link to="../conversation" relative="path">
              {t('participant.report.toConversation')}
            </Link>
          </Button>
        }
      />
    );
  }

  const labels = new Map(simulation.criteria.map((criterion) => [criterion.id, criterion.label]));

  function cite(criterionId: string, n: number) {
    setCited({ criterionId, n });
    // On wide screens the transcript sits beside the criteria: bring the turn into view there.
    // Below that, the cited turn is shown in place under its criterion, so the page does not jump.
    const besideCriteria =
      typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1024px)').matches;
    if (!besideCriteria) return;
    window.requestAnimationFrame(() => {
      document.getElementById(utteranceId(n))?.scrollIntoView({
        block: 'nearest',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    });
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold leading-9 tracking-[-0.01em]">
            {t('participant.report.title')}
          </h1>
          <p className="text-sm text-ink-muted">{simulation.title}</p>
        </div>
        <div className="flex flex-wrap gap-2" data-print-hide>
          <Button size="sm" variant="ghost" onClick={() => window.print()}>
            <Printer aria-hidden="true" className="size-4" />
            {t('participant.report.print')}
          </Button>
          {canRestart && (
            <Button
              size="sm"
              onClick={async () => {
                if (await restart()) navigate('..', { relative: 'path' });
              }}
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              {t('participant.report.practiceAgain')}
            </Button>
          )}
        </div>
      </header>

      {evaluation.generation.simulated && (
        <Notice tone="sample">{t('participant.report.simulatedNotice')}</Notice>
      )}

      <section
        aria-label={t('participant.report.overall')}
        className="grid gap-6 border-y border-rule py-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center"
      >
        {evaluation.overallScore !== null && (
          <div className="flex items-end gap-4">
            <div>
              <p className="text-meta text-ink-muted">{t('participant.report.overall')}</p>
              <p
                className="text-5xl font-semibold leading-[56px] text-ink"
                data-testid="overall-score"
              >
                {evaluation.overallScore}
              </p>
            </div>
            <div className="pb-2">
              <Badge tone={evaluation.passed ? 'success' : 'warning'} dot={false}>
                {evaluation.passed ? (
                  <CircleCheck aria-hidden="true" className="size-3.5" />
                ) : (
                  <TriangleAlert aria-hidden="true" className="size-3.5" />
                )}
                {evaluation.passed
                  ? t('participant.report.passed')
                  : t('participant.report.notPassed')}
              </Badge>
              <p className="mt-1 text-meta tabular-nums text-ink-muted">
                {t('participant.report.target', { score: evaluation.passingScore ?? 0 })}
              </p>
            </div>
          </div>
        )}
        <p className="max-w-[65ch] text-[15px] leading-7 sm:border-s sm:border-rule sm:ps-6">
          {evaluation.summary}
        </p>
      </section>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-8">
          <section aria-labelledby="report-criteria">
            <h2 id="report-criteria" className="text-base">
              {t('participant.report.criteriaTitle')}
            </h2>
            <MeterList
              label={t('participant.report.criteriaTitle')}
              target={evaluation.passingScore ?? undefined}
              emphasisId={cited?.criterionId ?? null}
              rows={evaluation.criteria.map((criterion) => ({
                id: criterion.criterionId,
                label: labels.get(criterion.criterionId) ?? criterion.criterionId,
                value: criterion.score,
                detail: (
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-meta font-medium text-ink-muted">
                        {t('participant.report.evidence')}
                      </dt>
                      <dd className="mt-1 leading-6">
                        {criterion.evidenceRefs.length > 0
                          ? criterion.evidence
                          : t('participant.report.noEvidence')}
                        {criterion.evidenceRefs.length > 0 && (
                          <span
                            className="mt-2 flex flex-wrap items-center gap-1.5"
                            data-print-hide
                          >
                            <span className="text-meta text-ink-muted">
                              {t('participant.report.fromConversation')}:
                            </span>
                            {criterion.evidenceRefs.map((n) => {
                              const active =
                                cited?.n === n && cited.criterionId === criterion.criterionId;
                              return (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() => cite(criterion.criterionId, n)}
                                  aria-label={t('participant.report.citationAria', { n })}
                                  aria-pressed={active}
                                  className={cn(
                                    'inline-flex h-6 items-center rounded-full px-2 text-meta font-medium tabular-nums ring-1 ring-inset transition-colors duration-150',
                                    active
                                      ? 'bg-accent text-white ring-accent'
                                      : 'bg-highlight text-magenta-700 ring-highlight-rule hover:bg-magenta-100',
                                  )}
                                >
                                  {t('participant.report.citation', { n })}
                                </button>
                              );
                            })}
                          </span>
                        )}
                        {cited?.criterionId === criterion.criterionId &&
                          transcript[cited.n - 1] && (
                            <CitedTurn
                              n={cited.n}
                              speaker={
                                transcript[cited.n - 1]?.role === 'learner'
                                  ? t('conversation.learner')
                                  : simulation.character.name
                              }
                              text={transcript[cited.n - 1]?.content ?? ''}
                            />
                          )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-meta font-medium text-ink-muted">
                        {t('participant.report.suggestion')}
                      </dt>
                      <dd className="mt-1 leading-6">{criterion.suggestion}</dd>
                    </div>
                  </dl>
                ),
              }))}
            />
          </section>

          {(evaluation.strengths.length > 0 || evaluation.improvements.length > 0) && (
            <section className="grid gap-6 border-t border-rule pt-6 sm:grid-cols-2">
              {[
                { title: t('participant.report.strengths'), items: evaluation.strengths },
                { title: t('participant.report.improvements'), items: evaluation.improvements },
              ].map((group) => (
                <div key={group.title}>
                  <h2 className="text-base">{group.title}</h2>
                  {group.items.length === 0 ? (
                    <p className="mt-2 text-sm text-ink-muted">—</p>
                  ) : (
                    <ul className="mt-2 space-y-2 text-sm leading-6">
                      {group.items.map((item) => (
                        <li key={item} className="flex gap-2">
                          <span
                            aria-hidden="true"
                            className="mt-2.5 size-1.5 shrink-0 rounded-full bg-plum-300"
                          />
                          {item}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>

        <aside aria-labelledby="report-transcript" className="lg:sticky lg:top-6">
          <div className="overflow-hidden rounded-sheet border border-rule">
            <h2
              id="report-transcript"
              className="border-b border-rule bg-canvas/60 px-4 py-3 text-[15px]"
            >
              {t('conversation.transcript')}
            </h2>
            <Transcript
              label={t('conversation.transcript')}
              messages={transcript}
              characterName={simulation.character.name}
              highlighted={cited?.n ?? null}
              className="max-h-[70dvh] print:max-h-none"
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
