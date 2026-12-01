import { CircleAlert, MessageSquareQuote, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { FeedbackReport } from '../../components/report/FeedbackReport';
import { Button } from '../../components/ui/Button';
import { Notice } from '../../components/ui/Notice';
import { EmptyState, InlineSpinner } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { usePageTitle } from '../../lib/use-page-title';
import { DeleteSessionAction } from './DeleteSession';
import { useParticipantSession } from './session-context';

/** Seconds until the next check, refreshed every second while the feedback is queued. */
function useSecondsUntil(at: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (at === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [at]);
  return at === null ? null : Math.max(0, Math.ceil((at - now) / 1000));
}

export function ReportPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const {
    simulation,
    transcript,
    evaluation,
    feedback,
    completion,
    requestFeedback,
    restart,
    canRestart,
    branding,
    removed,
  } = useParticipantSession();
  usePageTitle(`${t('participant.report.title')} · ${simulation.title}`);
  const seconds = useSecondsUntil(
    feedback.status === 'pending' || feedback.status === 'deferred' ? feedback.nextCheckAt : null,
  );

  // Back on this page after the conversation ended (a reload, a later visit): ask for the
  // feedback. The provider runs at most one request loop.
  const ended = completion !== null;
  useEffect(() => {
    if (ended && !evaluation && feedback.status === 'none') requestFeedback();
  }, [ended, evaluation, feedback.status, requestFeedback]);

  const practiceAgain = canRestart && (
    <Button
      size="sm"
      onClick={async () => {
        if (await restart()) navigate('..', { relative: 'path' });
      }}
    >
      <RotateCcw aria-hidden="true" className="size-4" />
      {t('participant.report.practiceAgain')}
    </Button>
  );

  // The organisation's closing words, shown once the conversation has ended.
  const closing = ended && branding.completionMessage && (
    <p
      className="mx-auto max-w-[65ch] whitespace-pre-line text-[15px] leading-7"
      data-testid="completion-message"
    >
      {branding.completionMessage}
    </p>
  );

  if (removed) {
    return (
      <EmptyState
        icon={Trash2}
        title={t('participant.privacy.removedTitle')}
        description={t('participant.privacy.removed')}
      />
    );
  }

  if (!evaluation) {
    if (feedback.status === 'deferred') {
      const reason = feedback.reason ?? 'facilitator';
      return (
        <section
          aria-labelledby="feedback-deferred"
          className="mx-auto max-w-xl space-y-3 py-12 text-center"
          data-testid="feedback-deferred"
        >
          {closing}
          <h1 id="feedback-deferred" className="text-2xl font-semibold leading-9">
            {t(`participant.report.deferred.${reason}.title`)}
          </h1>
          <p className="text-[15px] leading-7 text-ink-muted">
            {t(`participant.report.deferred.${reason}.body`)}
          </p>
          {feedback.nextCheckAt !== null && (
            <div className="flex justify-center pt-2">
              <InlineSpinner
                label={
                  seconds !== null && seconds > 0
                    ? t('participant.report.pendingNext', { seconds })
                    : t('common.loading')
                }
              />
            </div>
          )}
          {reason === 'cancelled' && practiceAgain && (
            <div className="flex justify-center pt-2">{practiceAgain}</div>
          )}
          <DeleteSessionAction className="flex justify-center pt-4" />
        </section>
      );
    }
    if (feedback.status === 'pending' || (ended && feedback.status === 'none')) {
      return (
        <section
          aria-labelledby="feedback-pending"
          className="mx-auto max-w-xl space-y-3 py-12 text-center"
          data-testid="feedback-pending"
        >
          {closing}
          <h1 id="feedback-pending" className="text-2xl font-semibold leading-9">
            {t('participant.report.pendingTitle')}
          </h1>
          <p className="text-[15px] leading-7 text-ink-muted">
            {t('participant.report.pendingBody')}
          </p>
          <div className="flex justify-center pt-2">
            <InlineSpinner
              label={
                seconds !== null && seconds > 0
                  ? t('participant.report.pendingNext', { seconds })
                  : t('common.loading')
              }
            />
          </div>
          <DeleteSessionAction className="flex justify-center pt-4" />
        </section>
      );
    }
    if (feedback.status === 'failed') {
      return (
        <section
          aria-labelledby="feedback-failed"
          className="mx-auto max-w-xl space-y-3 py-12 text-center"
        >
          <CircleAlert
            aria-hidden="true"
            className="mx-auto size-7 text-plum-300"
            strokeWidth={1.5}
          />
          <h1 id="feedback-failed" className="text-2xl font-semibold leading-9">
            {t('participant.report.failedTitle')}
          </h1>
          <p className="text-[15px] leading-7 text-ink-muted">
            {t('participant.report.failedBody')}
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Button variant="primary" onClick={() => requestFeedback(true)}>
              {t('participant.report.retry')}
            </Button>
            {practiceAgain}
          </div>
          <DeleteSessionAction className="flex justify-center pt-4" />
        </section>
      );
    }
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
          {practiceAgain}
        </div>
      </header>
      {branding.completionMessage && (
        <p
          className="max-w-[65ch] whitespace-pre-line text-[15px] leading-7"
          data-testid="completion-message"
        >
          {branding.completionMessage}
        </p>
      )}

      <FeedbackReport
        report={evaluation}
        transcript={transcript}
        characterName={simulation.character.name}
        header={
          evaluation.generation.simulated && (
            <Notice tone="sample">{t('participant.report.simulatedNotice')}</Notice>
          )
        }
        footer={
          <>
            {canRestart && (
              <section
                className="flex flex-col gap-3 border-t border-rule pt-6 sm:flex-row sm:items-center sm:justify-between"
                data-print-hide
              >
                <p className="text-sm text-ink-muted">
                  {t('participant.report.practiceAgainHint')}
                </p>
                {practiceAgain}
              </section>
            )}
            <DeleteSessionAction className="border-t border-rule pt-4" />
          </>
        }
      />
    </div>
  );
}
