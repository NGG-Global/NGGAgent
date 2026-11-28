import { CircleAlert, CircleCheck, Clock, FlaskConical, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { STATE_VARIABLE_KEYS, rehearsalIssues, toParticipantView } from '@ngg/shared';
import type {
  ConversationMessage,
  DefinitionIssue,
  EngineState,
  EvaluationResponse,
  SessionCompletion,
  TurnResponse,
} from '@ngg/shared';
import { Composer } from '../../components/conversation/Composer';
import { Transcript, TypingRow } from '../../components/conversation/Transcript';
import { Avatar } from '../../components/ui/Avatar';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { ErrorState } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { newRequestKey, toApiRequestError } from '../../lib/api';
import { isolateLtr } from '../../lib/format';
import type { ApiRequestError } from '../../lib/api';
import type { StudioStore } from '../studio/store';
import { SectionIntro } from './ContentSections';
import { CoverArt } from './CoverArt';
import { useEditor } from './editor-context';
import { fieldLabel } from './model';

export function PreviewPanel({
  store,
  issues,
  onGoTo,
}: {
  store: StudioStore;
  issues: readonly DefinitionIssue[];
  onGoTo: (issue: DefinitionIssue) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <SectionIntro>{t('editor.preview.intro')}</SectionIntro>
      <ParticipantView />
      <Readiness issues={issues} onGoTo={onGoTo} />
      <Rehearsal store={store} />
    </div>
  );
}

function ParticipantView() {
  const { t } = useI18n();
  const { definition } = useEditor();
  const view = toParticipantView('preview', definition);
  const untitled = t('editor.untitled');
  return (
    <Sheet title={t('editor.preview.participant')} bodyClassName="p-0">
      <CoverArt cover={definition.general.coverImage} className="max-h-40" />
      <div className="space-y-5 p-4 sm:p-5">
        <div>
          <h3 className="text-xl font-semibold leading-8">{view.title || untitled}</h3>
          <p className="mt-1 flex items-center gap-1.5 text-meta text-ink-muted">
            <Clock aria-hidden="true" className="size-4" />
            {t('editor.preview.facts', { minutes: view.estimatedMinutes, turns: view.maxTurns })}
          </p>
          {view.summary && (
            <p className="mt-3 max-w-[65ch] text-sm leading-6 text-ink-muted">{view.summary}</p>
          )}
        </div>
        <div className="flex items-start gap-3">
          <Avatar name={view.character.name || '?'} tone={definition.character.avatarTone} />
          <div className="min-w-0">
            <p className="font-semibold">{view.character.name || '—'}</p>
            <p className="text-meta text-ink-muted">{view.character.role}</p>
            {view.character.openingLine && (
              <p className="mt-2 max-w-[65ch] rounded-control bg-canvas px-3 py-2 text-sm leading-6">
                {view.character.openingLine}
              </p>
            )}
          </div>
        </div>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-meta font-medium text-ink-muted">{t('editor.preview.role')}</dt>
            <dd className="mt-0.5 text-sm font-medium text-plum-700">{view.learnerRole || '—'}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-meta font-medium text-ink-muted">{t('editor.preview.briefing')}</dt>
            <dd className="mt-0.5 max-w-[65ch] text-sm leading-6">{view.learnerBriefing || '—'}</dd>
          </div>
          {view.objectives.length > 0 && (
            <div className="sm:col-span-2">
              <dt className="text-meta font-medium text-ink-muted">
                {t('editor.preview.objectives')}
              </dt>
              <dd>
                <ul className="mt-1 list-disc space-y-1 ps-5 text-sm leading-6 marker:text-plum-300">
                  {view.objectives.map((objective, index) => (
                    <li key={index}>{objective}</li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
          {view.criteria.length > 0 && (
            <div className="sm:col-span-2">
              <dt className="text-meta font-medium text-ink-muted">
                {t('editor.preview.criteria')}
              </dt>
              <dd className="mt-1 text-sm leading-6">
                {view.criteria.map((criterion) => criterion.label).join(' · ')}
              </dd>
            </div>
          )}
        </dl>
      </div>
    </Sheet>
  );
}

function Readiness({
  issues,
  onGoTo,
}: {
  issues: readonly DefinitionIssue[];
  onGoTo: (issue: DefinitionIssue) => void;
}) {
  const { t } = useI18n();
  return (
    <Sheet title={t('editor.preview.readiness')} bodyClassName="p-4 sm:p-5">
      {issues.length === 0 ? (
        <p className="flex items-center gap-2 text-sm font-medium text-success">
          <CircleCheck aria-hidden="true" className="size-4" />
          {t('editor.preview.ready')}
        </p>
      ) : (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-sm font-medium text-ink">
            <CircleAlert aria-hidden="true" className="size-4 text-danger" />
            {t('editor.preview.issues', { count: issues.length })}
          </p>
          <ul className="divide-y divide-rule">
            {issues.map((issue) => (
              <li
                key={issue.path}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="text-sm">
                  <span className="text-ink-muted">{t(`editor.tabs.${issue.section}`)} · </span>
                  {fieldLabel(issue.path, t)}
                  <span className="text-ink-muted"> · {t(`editor.validation.${issue.code}`)}</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => onGoTo(issue)}>
                  {t('editor.preview.goTo')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}

/** Creator-only rehearsal of the draft as it is now, with the mock provider. */
function Rehearsal({ store }: { store: StudioStore }) {
  const { t } = useI18n();
  const { definition } = useEditor();
  const [exchanges, setExchanges] = useState<ConversationMessage[]>([]);
  const [turns, setTurns] = useState<Record<number, TurnResponse>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<'turn' | 'evaluation' | null>(null);
  const [error, setError] = useState<ApiRequestError | null>(null);
  const [result, setResult] = useState<EvaluationResponse | null>(null);
  // One id per rehearsal conversation keeps it on one model while that model is healthy.
  const [conversationId, setConversationId] = useState(newRequestKey);
  // The same message sent again after a failure keeps its key, so it is never answered twice.
  const pendingKey = useRef<{ text: string; key: string } | null>(null);
  // The character's state travels with the rehearsal (creators see it; participants never do).
  const [engineState, setEngineState] = useState<EngineState | undefined>(undefined);
  const [completion, setCompletion] = useState<SessionCompletion | null>(null);
  const startedAt = useRef<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const blocking = useMemo(() => rehearsalIssues(definition), [definition]);
  const view = toParticipantView('preview', definition);
  const transcript: ConversationMessage[] = [
    { role: 'character', content: view.character.openingLine || '…' },
    ...exchanges,
  ];
  const learnerTurns = exchanges.filter((m) => m.role === 'learner').length;
  const limitReached = learnerTurns >= view.maxTurns || completion !== null;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [exchanges.length, busy]);

  function reset() {
    setConversationId(newRequestKey());
    setExchanges([]);
    setTurns({});
    setResult(null);
    setError(null);
    setEngineState(undefined);
    setCompletion(null);
    startedAt.current = null;
  }

  async function send() {
    const text = message.trim();
    setBusy('turn');
    setError(null);
    try {
      const key = pendingKey.current?.text === text ? pendingKey.current.key : newRequestKey();
      pendingKey.current = { text, key };
      startedAt.current ??= Date.now();
      const turn = await store.rehearseTurn(
        {
          definition,
          history: transcript,
          message: text,
          ...(engineState ? { state: engineState } : {}),
          elapsedMinutes: (Date.now() - startedAt.current) / 60_000,
        },
        undefined,
        { idempotencyKey: key, conversationId },
      );
      pendingKey.current = null;
      setEngineState(turn.state);
      setCompletion(turn.completion ?? null);
      const replyNumber = transcript.length + 2;
      setExchanges((current) => [
        ...current,
        { role: 'learner', content: text },
        { role: 'character', content: turn.reply },
      ]);
      setTurns((current) => ({ ...current, [replyNumber]: turn }));
      setMessage('');
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setBusy(null);
    }
  }

  async function evaluate() {
    setBusy('evaluation');
    setError(null);
    try {
      setResult(await store.rehearseEvaluation({ definition, transcript, completion }));
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet
      title={t('editor.preview.rehearsal')}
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
          disabled={exchanges.length === 0 || busy !== null}
          onClick={reset}
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          {t('editor.preview.reset')}
        </Button>
      }
    >
      <div className="border-b border-rule p-3 sm:p-4">
        <Notice tone="sample">{t('editor.preview.rehearsalNotice')}</Notice>
      </div>
      {blocking.length > 0 ? (
        <p className="p-4 text-sm text-ink-muted sm:p-5">
          {t('editor.preview.notReady', {
            fields: [...new Set(blocking.map((issue) => fieldLabel(issue.path, t)))].join(', '),
          })}
        </p>
      ) : (
        <>
          <Transcript
            ref={listRef}
            label={t('conversation.transcript')}
            messages={transcript}
            characterName={view.character.name}
            className="max-h-[26rem]"
            renderMeta={(n) => {
              const turn = turns[n];
              if (!turn) return null;
              return (
                <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-meta text-ink-muted">
                  <span>
                    {t('editor.preview.stance')}:{' '}
                    <strong className="font-medium text-ink">
                      {t(`editor.preview.stances.${turn.characterState}`)}
                    </strong>
                  </span>
                  <span>
                    {t('editor.preview.provider')}:{' '}
                    <bdi className="font-medium text-ink">{turn.generation.provider}</bdi> ·{' '}
                    <bdi dir="ltr">{turn.generation.model}</bdi>
                  </span>
                  {turn.state && Object.keys(turn.state.variables).length > 0 && (
                    <span>
                      {t('editor.preview.state')}:{' '}
                      {STATE_VARIABLE_KEYS.filter((key) => turn.state?.variables[key] !== undefined)
                        .map(
                          (key) =>
                            `${t(`editor.dynamics.variables.${key}`)} ${turn.state?.variables[key] ?? ''}`,
                        )
                        .join(' · ')}
                    </span>
                  )}
                  {turn.completion && (
                    <strong className="font-medium text-ink">
                      {t(`conversation.completion.reasons.${turn.completion.reason}`)}
                      {turn.completion.outcome &&
                        ` · ${t(`conversation.completion.outcomes.${turn.completion.outcome}`)}`}
                    </strong>
                  )}
                </p>
              );
            }}
            footer={
              busy === 'turn' ? (
                <TypingRow characterName={view.character.name} n={transcript.length + 2} />
              ) : undefined
            }
          />
          <div className="space-y-3 border-t border-rule p-3 sm:p-4">
            {error && <ErrorState error={error} className="py-4" />}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-meta text-ink-muted">
                {t('participant.conversation.turnsLeft', { count: view.maxTurns - learnerTurns })}
              </p>
              <Button
                size="sm"
                disabled={learnerTurns === 0 || busy !== null}
                loading={busy === 'evaluation'}
                onClick={() => void evaluate()}
              >
                {t('editor.preview.finish')}
              </Button>
            </div>
            <Composer
              value={message}
              onChange={setMessage}
              onSubmit={() => void send()}
              disabled={limitReached || busy === 'evaluation'}
              sending={busy === 'turn'}
              disabledReason={
                completion
                  ? t(`conversation.completion.reasons.${completion.reason}`)
                  : limitReached
                    ? t('participant.conversation.limitReached')
                    : undefined
              }
            />
          </div>
          {result && <RehearsalResult result={result} />}
        </>
      )}
    </Sheet>
  );
}

function RehearsalResult({ result }: { result: EvaluationResponse }) {
  const { t } = useI18n();
  const scored = result.mode === 'scored';
  const { overall } = result;
  return (
    <section
      aria-labelledby="rehearsal-result"
      className="space-y-4 border-t border-rule p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3 id="rehearsal-result" className="text-base font-semibold">
          {t('editor.preview.result')}
        </h3>
        {overall.status === 'insufficient_evidence' ? (
          <Badge tone="neutral">{t('participant.report.insufficientTitle')}</Badge>
        ) : scored && overall.passed !== null ? (
          <Badge tone={overall.passed ? 'success' : 'warning'}>
            {t(overall.passed ? 'editor.preview.passed' : 'editor.preview.notPassed')}
          </Badge>
        ) : (
          <Badge tone="info">{t('editor.preview.qualitative')}</Badge>
        )}
      </div>
      {scored && overall.score !== null && (
        <p className="text-sm">
          {t('editor.preview.overall')}:{' '}
          <strong className="text-lg font-semibold tabular-nums">{overall.score}</strong>
          {overall.passingScore !== null && (
            <span className="text-ink-muted">
              {' '}
              · {t('editor.preview.target', { score: overall.passingScore })}
            </span>
          )}
        </p>
      )}
      <p className="text-meta tabular-nums text-ink-muted">
        {t('participant.report.coverage', {
          assessed: overall.assessedCriteria,
          total: overall.totalCriteria,
        })}
      </p>
      <p className="max-w-[65ch] text-sm leading-6 text-ink-muted">{result.summary}</p>
      {result.criticalMistakes.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-danger">
            {t('editor.preview.criticalMistakes')}
          </h4>
          <ul className="mt-1 list-disc ps-5 text-sm leading-6">
            {result.criticalMistakes.map((mistake) => (
              <li key={mistake.mistakeId}>{mistake.description}</li>
            ))}
          </ul>
        </div>
      )}
      <ul className="divide-y divide-rule">
        {result.criteria.map((criterion) => (
          <li key={criterion.criterionId} className="space-y-1 py-3">
            <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm font-medium">
              {criterion.label}
              {criterion.status === 'not_assessable' ? (
                <span className="text-meta text-ink-muted">
                  {t('participant.report.notAssessable')}
                </span>
              ) : (
                criterion.score !== null && (
                  <span className="tabular-nums text-ink-muted">
                    {t('participant.report.scoreOf', {
                      score: isolateLtr(String(criterion.score)),
                      max: isolateLtr(String(result.scale.max)),
                    })}
                  </span>
                )
              )}
            </p>
            {criterion.explanation && (
              <p className="text-meta leading-5 text-ink-muted">{criterion.explanation}</p>
            )}
            {criterion.excerpts.map((excerpt) => (
              <p key={`${excerpt.n}:${excerpt.quote}`} className="text-meta leading-5">
                <span className="tabular-nums text-ink-subtle">
                  {t('participant.report.citation', { n: excerpt.n })}:
                </span>{' '}
                “{excerpt.quote}”
              </p>
            ))}
          </li>
        ))}
      </ul>
      {result.nextSteps.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold">{t('participant.report.nextStepsTitle')}</h4>
          <ol className="mt-1 list-decimal ps-5 text-sm leading-6">
            {result.nextSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      )}
      {result.limitations.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold">{t('participant.report.limitationsTitle')}</h4>
          <ul className="mt-1 list-disc ps-5 text-meta leading-5 text-ink-muted">
            {result.limitations.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
