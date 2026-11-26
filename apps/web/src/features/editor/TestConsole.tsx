import { FlaskConical, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ConversationMessage, PublicSimulation, TurnResponse } from '@ngg/shared';
import { Composer } from '../../components/conversation/Composer';
import { Transcript, TypingRow } from '../../components/conversation/Transcript';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Layout';
import { ErrorState } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { api, toApiRequestError } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { useApiQuery } from '../../lib/use-api-query';

/** Creator-only rehearsal of a published simulation, showing the internal signals participants never see. */
export function TestConsole({ simulationId }: { simulationId: string }) {
  const query = useApiQuery(`test-console:${simulationId}`, (signal) =>
    api.getDemoSimulation(simulationId, signal),
  );
  if (query.status === 'loading') return null;
  if (query.status === 'error') return <ErrorState error={query.error} onRetry={query.reload} />;
  return <Console key={query.data.id} simulation={query.data} />;
}

function Console({ simulation }: { simulation: PublicSimulation }) {
  const { t } = useI18n();
  const [exchanges, setExchanges] = useState<ConversationMessage[]>([]);
  const [turns, setTurns] = useState<Record<number, TurnResponse>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ApiRequestError | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const transcript: ConversationMessage[] = [
    { role: 'character', content: simulation.character.openingLine },
    ...exchanges,
  ];
  const learnerTurns = exchanges.filter((m) => m.role === 'learner').length;
  const limitReached = learnerTurns >= simulation.maxTurns;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [exchanges.length, sending]);

  async function send() {
    const message = draft.trim();
    setSending(true);
    setError(null);
    try {
      const turn = await api.sendDemoTurn(simulation.id, { history: transcript, message });
      const replyNumber = transcript.length + 2;
      setExchanges((current) => [
        ...current,
        { role: 'learner', content: message },
        { role: 'character', content: turn.reply },
      ]);
      setTurns((current) => ({ ...current, [replyNumber]: turn }));
      setDraft('');
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setSending(false);
    }
  }

  return (
    <Sheet
      title={t('editor.tabs.test')}
      meta={
        <Badge tone="warning">
          <FlaskConical aria-hidden="true" className="size-3" />
          {t('demo.participantBadge')}
        </Badge>
      }
      actions={
        <Button
          size="sm"
          variant="ghost"
          disabled={exchanges.length === 0 || sending}
          onClick={() => {
            setExchanges([]);
            setTurns({});
            setError(null);
          }}
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          {t('editor.test.reset')}
        </Button>
      }
    >
      <Transcript
        ref={listRef}
        label={t('conversation.transcript')}
        messages={transcript}
        characterName={simulation.character.name}
        className="max-h-[26rem]"
        renderMeta={(n) => {
          const turn = turns[n];
          if (!turn) return null;
          return (
            <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-meta text-ink-muted">
              <span>
                {t('editor.test.stance')}:{' '}
                <strong className="font-medium text-ink">
                  {t(`editor.test.stances.${turn.characterState}`)}
                </strong>
              </span>
              <span>
                {t('editor.test.provider')}:{' '}
                <bdi className="font-medium text-ink">{turn.generation.provider}</bdi> ·{' '}
                <bdi dir="ltr">{turn.generation.model}</bdi>
              </span>
            </p>
          );
        }}
        footer={
          sending ? (
            <TypingRow characterName={simulation.character.name} n={transcript.length + 2} />
          ) : undefined
        }
      />
      <div className="space-y-3 border-t border-rule p-3 sm:p-4">
        {error && <ErrorState error={error} className="py-4" />}
        <p className="text-meta text-ink-muted">
          {t('participant.conversation.turnsLeft', { count: simulation.maxTurns - learnerTurns })}
        </p>
        <Composer
          value={draft}
          onChange={setDraft}
          onSubmit={() => void send()}
          disabled={limitReached}
          sending={sending}
          disabledReason={limitReached ? t('participant.conversation.limitReached') : undefined}
        />
      </div>
    </Sheet>
  );
}
