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
  usePageTitle(simulation.title);
  const [draft, setDraft] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const limitReached = turnsRemaining <= 0;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [transcript.length, busy]);

  if (evaluation) return <Navigate to="../report" relative="path" replace />;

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
            onClick={() => setConfirmEnd(true)}
            disabled={learnerTurns === 0 || busy !== 'idle'}
            title={learnerTurns === 0 ? t('participant.conversation.endNeedsMessage') : undefined}
          >
            {t('participant.conversation.end')}
          </Button>
        </div>

        <div className="overflow-hidden rounded-sheet border border-rule">
          <div className="flex items-center gap-3 border-b border-rule bg-canvas/60 px-4 py-3">
            <Avatar name={simulation.character.name} size="sm" />
            <div className="min-w-0 flex-1">
              <h1 id="conversation-heading" className="truncate text-[15px] font-semibold">
                {simulation.character.name}
              </h1>
              <p className="truncate text-meta text-ink-muted">{simulation.character.role}</p>
            </div>
            <p className="shrink-0 text-meta tabular-nums text-ink-muted">
              {t('participant.conversation.turnsLeft', { count: turnsRemaining })}
            </p>
          </div>
          <Transcript
            ref={listRef}
            label={t('conversation.transcript')}
            messages={transcript}
            characterName={simulation.character.name}
            className="max-h-[min(58dvh,34rem)] min-h-56"
            footer={
              busy === 'sending' ? (
                <TypingRow characterName={simulation.character.name} n={transcript.length + 2} />
              ) : undefined
            }
          />
          <div className="space-y-3 border-t border-rule bg-sheet p-3 sm:p-4">
            {limitReached && (
              <Notice tone="info">{t('participant.conversation.limitReached')}</Notice>
            )}
            {error && <Notice tone="error">{t(`errors.${error.code}`)}</Notice>}
            <Composer
              value={draft}
              onChange={setDraft}
              onSubmit={() => void send()}
              disabled={limitReached || busy === 'evaluating'}
              sending={busy === 'sending'}
              disabledReason={limitReached ? t('participant.conversation.limitReached') : undefined}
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
