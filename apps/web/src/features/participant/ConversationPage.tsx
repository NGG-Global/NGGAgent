import { ListChecks } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Composer } from '../../components/conversation/Composer';
import { Transcript, TypingRow } from '../../components/conversation/Transcript';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { BackLink } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { ConfirmDialog, Sheet as SidePanel } from '../../components/ui/Overlay';
import { useI18n } from '../../i18n/context';
import { usePageTitle } from '../../lib/use-page-title';
import { useParticipantSession } from './session-context';

/** The current time, refreshed at the given interval (or not at all). */
function useNow(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (intervalMs === null) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [intervalMs]);
  return now;
}

function BriefingPanel() {
  const { t } = useI18n();
  const { simulation } = useParticipantSession();
  return (
    <div className="space-y-4 text-sm">
      <div>
        <p className="text-meta font-medium text-ink-muted">{t('participant.intro.yourRole')}</p>
        <p className="font-medium text-plum-700">{simulation.learnerRole}</p>
      </div>
      <div>
        <p className="mb-1.5 text-meta font-medium text-ink-muted">
          {t('participant.intro.objectives')}
        </p>
        <ul className="space-y-1.5 leading-6">
          {simulation.objectives.map((objective) => (
            <li key={objective} className="flex gap-2">
              <span
                aria-hidden="true"
                className="mt-2.5 size-1.5 shrink-0 rounded-full bg-plum-300"
              />
              {objective}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function ConversationPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const session = useParticipantSession();
  const { simulation, transcript, turnsRemaining, learnerTurns, busy, error, evaluation } = session;
  const { completion, streaming, waitingUntil, endsAt } = session;
  usePageTitle(simulation.title);
  const [draft, setDraft] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const now = useNow(waitingUntil !== null ? 1000 : endsAt ? 30_000 : null);
  const limitReached = turnsRemaining <= 0 || completion !== null;
  const minutesLeft = endsAt ? Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 60_000)) : null;
  const waitSeconds =
    waitingUntil !== null ? Math.max(1, Math.ceil((waitingUntil - now) / 1000)) : null;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [transcript.length, busy, streaming]);

  if (evaluation) return <Navigate to="../report" relative="path" replace />;
  if (!session.ready || session.removed) return <Navigate to=".." relative="path" replace />;

  async function send() {
    const message = draft.trim();
    setDraft('');
    // On failure the message comes back to the composer, so nothing typed is lost.
    if (!(await session.send(message))) setDraft(message);
  }

  async function end() {
    if (await session.end()) navigate('../report', { relative: 'path' });
    setConfirmEnd(false);
  }

  const endLabel = completion
    ? t('participant.live.toFeedback')
    : t('participant.conversation.end');

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section aria-labelledby="conversation-heading" className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <BackLink to=".." className="-ms-2">
            {t('participant.conversation.backToBriefing')}
          </BackLink>
          <div className="flex-1" />
          <Button
            size="sm"
            variant="ghost"
            className="lg:hidden"
            onClick={() => setBriefingOpen(true)}
          >
            <ListChecks aria-hidden="true" className="size-4" />
            {t('participant.conversation.briefing')}
          </Button>
          <Button
            size="sm"
            variant={completion ? 'primary' : 'secondary'}
            onClick={() => (completion ? void end() : setConfirmEnd(true))}
            loading={completion !== null && busy === 'evaluating'}
            disabled={learnerTurns === 0 || (busy !== 'idle' && !completion)}
            title={learnerTurns === 0 ? t('participant.conversation.endNeedsMessage') : undefined}
          >
            {endLabel}
          </Button>
        </div>

        <div className="overflow-hidden rounded-sheet border border-rule">
          <div className="flex items-center gap-3 border-b border-rule bg-canvas/60 px-4 py-3">
            <Avatar
              name={simulation.character.name}
              size="sm"
              {...(simulation.character.avatarTone
                ? { tone: simulation.character.avatarTone }
                : {})}
            />
            <div className="min-w-0 flex-1">
              <h1 id="conversation-heading" className="truncate text-[15px] font-semibold">
                {simulation.character.name}
              </h1>
              <p className="truncate text-meta text-ink-muted">{simulation.character.role}</p>
            </div>
            <p className="shrink-0 text-meta tabular-nums text-ink-muted">
              {t('participant.conversation.turnsLeft', { count: turnsRemaining })}
              {minutesLeft !== null && (
                <> · {t('participant.live.minutesLeft', { count: minutesLeft })}</>
              )}
            </p>
          </div>
          <Transcript
            ref={listRef}
            label={t('conversation.transcript')}
            messages={transcript}
            characterName={simulation.character.name}
            className="max-h-[min(58dvh,34rem)] min-h-56"
            footer={
              busy === 'sending' && !streaming && waitingUntil === null ? (
                <TypingRow characterName={simulation.character.name} n={transcript.length + 1} />
              ) : undefined
            }
          />
          <div className="space-y-3 border-t border-rule bg-sheet p-3 sm:p-4">
            {waitSeconds !== null && (
              <Notice tone="info">
                {t('participant.live.waiting', {
                  name: simulation.character.name,
                  seconds: waitSeconds,
                })}
              </Notice>
            )}
            {completion ? (
              <Notice tone="info" title={t(`conversation.completion.reasons.${completion.reason}`)}>
                {completion.outcome
                  ? t(`conversation.completion.outcomes.${completion.outcome}`)
                  : t('participant.live.endedHint')}
              </Notice>
            ) : (
              limitReached && (
                <Notice tone="info">{t('participant.conversation.limitReached')}</Notice>
              )
            )}
            {error && (
              <Notice tone="error">
                {t(`errors.${error.code}`)}
                {draft !== '' && ` ${t('participant.live.retryHint')}`}
              </Notice>
            )}
            <Composer
              value={draft}
              onChange={setDraft}
              onSubmit={() => void send()}
              disabled={limitReached || busy === 'evaluating'}
              sending={busy === 'sending'}
              disabledReason={
                completion
                  ? t(`conversation.completion.reasons.${completion.reason}`)
                  : limitReached
                    ? t('participant.conversation.limitReached')
                    : undefined
              }
            />
          </div>
        </div>
        {learnerTurns === 0 && (
          <p className="mt-2 text-meta text-ink-muted">
            {t('participant.conversation.endNeedsMessage')}
          </p>
        )}
      </section>

      <aside aria-label={t('participant.conversation.briefing')} className="hidden lg:block">
        <div className="sticky top-6 rounded-sheet border border-rule p-4">
          <BriefingPanel />
        </div>
      </aside>

      <SidePanel
        open={briefingOpen}
        onOpenChange={setBriefingOpen}
        title={t('participant.conversation.briefing')}
        side="end"
        closeLabel={t('participant.conversation.backToConversation')}
      >
        <div className="p-4">
          <BriefingPanel />
        </div>
      </SidePanel>

      <ConfirmDialog
        open={confirmEnd}
        onOpenChange={setConfirmEnd}
        title={t('participant.conversation.endTitle')}
        description={t('participant.conversation.endDescription')}
        confirmLabel={t('participant.conversation.endConfirm')}
        loading={busy === 'evaluating'}
        onConfirm={() => void end()}
      />
    </div>
  );
}
