import { ArrowRight, ClipboardCheck, FlaskConical, RotateCcw, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { Link, useParams } from 'react-router';
import { LIMITS } from '@ngg/shared';
import type {
  ConversationMessage,
  EvaluationResponse,
  PublicSimulation,
  TurnResponse,
} from '@ngg/shared';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { Spinner } from '../../components/ui/Spinner';
import { useI18n } from '../../i18n/context';
import { api, toApiRequestError } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { cn } from '../../lib/cn';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';
import { EvaluationPanel } from './EvaluationPanel';

export function DemoPlayerPage() {
  const { simulationId = '' } = useParams();
  const { t } = useI18n();
  const query = useApiQuery(`demo-simulation:${simulationId}`, (signal) =>
    api.getDemoSimulation(simulationId, signal),
  );
  usePageTitle(query.status === 'success' ? query.data.title : t('simulations.title'));

  return (
    <>
      <Link
        to="/simulations"
        className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
      >
        <ArrowRight aria-hidden="true" className="size-4 ltr:rotate-180" />
        {t('player.back')}
      </Link>
      {query.status === 'loading' && <Spinner label={t('common.loading')} />}
      {query.status === 'error' && <ErrorAlert error={query.error} onRetry={query.reload} />}
      {/* Keyed so that switching simulations starts a fresh conversation. */}
      {query.status === 'success' && <Conversation key={query.data.id} simulation={query.data} />}
    </>
  );
}

function Briefing({ simulation }: { simulation: PublicSimulation }) {
  const { t } = useI18n();
  return (
    <Card className="space-y-4 text-sm">
      <h2 className="text-base font-semibold">{t('player.briefing')}</h2>
      <div>
        <h3 className="font-medium text-slate-500">{t('player.learnerRole')}</h3>
        <p className="mt-1 font-medium">{simulation.learnerRole}</p>
      </div>
      <p className="leading-relaxed text-slate-700">{simulation.learnerBriefing}</p>
      <div>
        <h3 className="mb-1 font-medium text-slate-500">{t('player.objectives')}</h3>
        <ul className="list-disc space-y-1 ps-5 text-slate-700">
          {simulation.objectives.map((objective) => (
            <li key={objective}>{objective}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-1 font-medium text-slate-500">{t('player.criteria')}</h3>
        <div className="flex flex-wrap gap-1.5">
          {simulation.criteria.map((criterion) => (
            <Badge key={criterion.id}>{criterion.label}</Badge>
          ))}
        </div>
      </div>
    </Card>
  );
}

function Conversation({ simulation }: { simulation: PublicSimulation }) {
  const { t } = useI18n();
  const [exchanges, setExchanges] = useState<ConversationMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<'idle' | 'sending' | 'evaluating'>('idle');
  const [lastTurn, setLastTurn] = useState<TurnResponse | null>(null);
  const [evaluation, setEvaluation] = useState<EvaluationResponse | null>(null);
  const [error, setError] = useState<ApiRequestError | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const transcript: ConversationMessage[] = [
    { role: 'character', content: simulation.character.openingLine },
    ...exchanges,
  ];
  const learnerTurns = exchanges.filter((m) => m.role === 'learner').length;
  const turnsRemaining = simulation.maxTurns - learnerTurns;
  const limitReached = turnsRemaining <= 0;
  const trimmed = draft.trim();
  const canSend =
    busy === 'idle' &&
    !evaluation &&
    !limitReached &&
    trimmed.length > 0 &&
    trimmed.length <= LIMITS.learnerMessageMaxChars;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [exchanges.length]);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    setBusy('sending');
    setError(null);
    try {
      const turn = await api.sendDemoTurn(simulation.id, { history: transcript, message: trimmed });
      setExchanges((current) => [
        ...current,
        { role: 'learner', content: trimmed },
        { role: 'character', content: turn.reply },
      ]);
      setLastTurn(turn);
      setDraft('');
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setBusy('idle');
    }
  }

  async function evaluate() {
    if (learnerTurns === 0 || busy !== 'idle') return;
    setBusy('evaluating');
    setError(null);
    try {
      setEvaluation(await api.evaluateDemo(simulation.id, { transcript }));
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setBusy('idle');
    }
  }

  function restart() {
    setExchanges([]);
    setDraft('');
    setLastTurn(null);
    setEvaluation(null);
    setError(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  const latestReply =
    exchanges.at(-1)?.role === 'character' ? exchanges.at(-1)?.content : undefined;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{t(`categories.${simulation.category}`)}</Badge>
          <Badge tone="warning">
            <FlaskConical aria-hidden="true" className="size-3.5" />
            {t('player.simulatedBadge')}
          </Badge>
        </div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{simulation.title}</h1>
        <p className="max-w-3xl text-slate-600">{simulation.summary}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="conversation-heading" className="min-w-0">
          <Card className="flex flex-col p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
              <div>
                <h2 id="conversation-heading" className="font-semibold">
                  {t('player.conversationWith', { name: simulation.character.name })}
                </h2>
                <p className="text-xs text-slate-500">{simulation.character.role}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                {lastTurn && (
                  <span>
                    {t('player.stance')}:{' '}
                    <strong>{t(`player.stances.${lastTurn.characterState}`)}</strong>{' '}
                    <span className="text-slate-500">({t('player.stanceNote')})</span>
                  </span>
                )}
                <span>{t('player.turnsRemaining', { count: turnsRemaining })}</span>
              </div>
            </div>

            <ol
              ref={listRef}
              tabIndex={0}
              aria-labelledby="conversation-heading"
              className="max-h-[28rem] min-h-64 space-y-3 overflow-y-auto px-5 py-4"
              data-testid="transcript"
            >
              {transcript.map((message, index) => (
                <li
                  key={index}
                  className={cn(
                    'flex',
                    message.role === 'learner' ? 'justify-start' : 'justify-end',
                  )}
                >
                  <div
                    className={cn(
                      'max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed',
                      message.role === 'learner'
                        ? 'rounded-ss-sm bg-brand-700 text-white'
                        : 'rounded-se-sm bg-slate-100 text-slate-900',
                    )}
                  >
                    <p className="mb-0.5 text-xs font-medium opacity-75">
                      {message.role === 'learner'
                        ? t('player.learnerLabel')
                        : simulation.character.name}
                    </p>
                    <p className="whitespace-pre-wrap">{message.content}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div aria-live="polite" className="sr-only">
              {latestReply
                ? t('player.newReply', { name: simulation.character.name, text: latestReply })
                : ''}
            </div>

            <div className="space-y-3 border-t border-slate-200 px-5 py-4">
              {limitReached && !evaluation && <Alert tone="info">{t('player.limitReached')}</Alert>}
              {error && <ErrorAlert error={error} />}
              {!evaluation && (
                <form onSubmit={send} className="space-y-2">
                  <label htmlFor="message" className="sr-only">
                    {t('player.messageLabel')}
                  </label>
                  <textarea
                    id="message"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={onKeyDown}
                    rows={3}
                    maxLength={LIMITS.learnerMessageMaxChars}
                    disabled={busy !== 'idle' || limitReached}
                    placeholder={t('player.messagePlaceholder')}
                    aria-describedby="message-hint message-count"
                    className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 disabled:bg-slate-50"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500">
                      <span id="message-hint">{t('player.keyboardHint')}</span>
                      {' · '}
                      <span id="message-count">
                        {t('player.characterCount', {
                          count: draft.length,
                          max: LIMITS.learnerMessageMaxChars,
                        })}
                      </span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={evaluate}
                        disabled={learnerTurns === 0 || busy !== 'idle'}
                        aria-describedby={learnerTurns === 0 ? 'evaluate-hint' : undefined}
                      >
                        <ClipboardCheck aria-hidden="true" className="size-4" />
                        {busy === 'evaluating' ? t('player.evaluating') : t('player.evaluate')}
                      </Button>
                      <Button type="submit" size="sm" disabled={!canSend}>
                        <Send aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                        {busy === 'sending' ? t('player.sending') : t('player.send')}
                      </Button>
                    </div>
                  </div>
                  {learnerTurns === 0 && (
                    <p id="evaluate-hint" className="text-xs text-slate-500">
                      {t('player.evaluateHint')}
                    </p>
                  )}
                </form>
              )}
              {evaluation && (
                <Button variant="secondary" size="sm" onClick={restart}>
                  <RotateCcw aria-hidden="true" className="size-4" />
                  {t('player.restart')}
                </Button>
              )}
            </div>
          </Card>
          <p className="mt-2 text-xs text-slate-500">{t('player.simulatedDetail')}</p>
        </section>

        <aside className="min-w-0">
          <Briefing simulation={simulation} />
        </aside>
      </div>

      {evaluation && <EvaluationPanel evaluation={evaluation} simulation={simulation} />}
    </div>
  );
}
