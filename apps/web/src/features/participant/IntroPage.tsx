import { Clock, LogIn, LogOut, RotateCcw, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AdmissionStatus } from '@ngg/shared';
import { Link, useLocation, useNavigate } from 'react-router';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Field, TextInput } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { InlineSpinner } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { usePageTitle } from '../../lib/use-page-title';
import { DeleteSessionAction } from './DeleteSession';
import { useParticipantSession } from './session-context';
import type { ParticipantSession } from './session-context';

const CODE_ERRORS = new Set(['access_code_required', 'access_code_invalid', 'access_code_locked']);

/**
 * What happens to the participant's data, in plain words: who sees the conversation and the
 * feedback, how long it is kept, and that it can be deleted. The demo keeps it in this browser.
 */
function PrivacySection({ privacy, access }: Pick<ParticipantSession, 'privacy' | 'access'>) {
  const { t } = useI18n();
  if (!privacy) {
    return (
      <Notice tone="info" className="mt-8 max-w-[65ch]">
        {t('participant.intro.privacy')}
      </Notice>
    );
  }
  const seen =
    privacy.facilitatorsSeeConversation && privacy.facilitatorsSeeFeedback
      ? 'both'
      : privacy.facilitatorsSeeConversation
        ? 'conversation'
        : privacy.facilitatorsSeeFeedback
          ? 'feedback'
          : 'none';
  const items = [
    t('participant.intro.privacy'),
    t(`participant.privacy.seen.${seen}`),
    access?.requiresSignIn ? t('participant.privacy.account') : t('participant.privacy.noAccount'),
    ...(privacy.retentionDays !== null
      ? [t('participant.privacy.retention', { days: privacy.retentionDays })]
      : []),
    t('participant.privacy.deletable'),
  ];
  return (
    <section aria-labelledby="intro-privacy" className="mt-8 max-w-[65ch]">
      <h2 id="intro-privacy" className="text-base">
        {t('participant.privacy.title')}
      </h2>
      <ul className="mt-2 space-y-1.5 text-[15px] leading-7">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-3 size-1.5 shrink-0 rounded-full bg-plum-300" />
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A workshop's waiting room: the participant's place and what happens next, in plain words.
 * The provider asks the server again on its own; the conversation opens when a place is free.
 */
function WaitingRoom({ admission, onLeave }: { admission: AdmissionStatus; onLeave: () => void }) {
  const { t } = useI18n();
  const moving = admission.retryAfterMs > 0;
  return (
    <section
      aria-labelledby="waiting-room"
      className="mt-8 max-w-[65ch] rounded-sheet border border-rule p-5"
      data-testid="waiting-room"
    >
      <div className="flex items-start gap-3">
        <Users aria-hidden="true" className="mt-1 size-5 shrink-0 text-plum-500" />
        <div className="min-w-0 space-y-2">
          <h2 id="waiting-room" className="text-base font-semibold">
            {t(`participant.live.queue.title.${admission.status}`)}
          </h2>
          <p role="status" className="text-[15px] leading-7">
            {admission.position !== null && moving && (
              <strong className="me-1 font-semibold">
                {admission.position === 1
                  ? t('participant.live.queue.next')
                  : t('participant.live.queue.position', { position: admission.position })}
                .
              </strong>
            )}
            {t(`participant.live.queue.body.${admission.status}`)}
          </p>
          {moving && (
            <p className="text-sm leading-6 text-ink-muted">
              {t('participant.live.queue.keepOpen')}
            </p>
          )}
          {moving && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <InlineSpinner label={t('participant.live.queue.checking')} />
              <Button size="sm" variant="ghost" onClick={onLeave}>
                <LogOut aria-hidden="true" className="size-4" />
                {t('participant.live.queue.leave')}
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function IntroPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const {
    simulation,
    started,
    evaluation,
    restart,
    begin,
    canRestart,
    error,
    admission,
    workshop,
    leaveQueue,
    branding,
    access,
    privacy,
    removed,
  } = useParticipantSession();
  const [starting, setStarting] = useState(false);
  const [left, setLeft] = useState(false);
  const [alias, setAlias] = useState('');
  const [code, setCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  usePageTitle(simulation.title);
  const needsSignIn = Boolean(access?.requiresSignIn && !access.signedIn);
  // Details asked for before the first entry only; a started session resumes by its cookie.
  const entering = !started && !evaluation && !admission && !removed && !needsSignIn;
  const askCode = entering && Boolean(access?.requiresCode);
  const askAlias = entering && privacy !== null && !access?.requiresSignIn;
  const codeError =
    askCode && error && CODE_ERRORS.has(error.code)
      ? t(`errors.${error.code}`)
      : askCode && codeTouched && !code.trim()
        ? t('participant.access.codeMissing')
        : undefined;

  async function enter(event?: FormEvent) {
    event?.preventDefault();
    if (askCode && !code.trim()) {
      setCodeTouched(true);
      return;
    }
    setStarting(true);
    setLeft(false);
    const ready = await begin({
      ...(alias.trim() ? { alias: alias.trim() } : {}),
      ...(askCode ? { accessCode: code } : {}),
    });
    setStarting(false);
    if (ready) navigate('conversation');
  }

  // Admitted from the waiting room: the conversation opens without another click.
  const waited = useRef(false);
  useEffect(() => {
    if (admission) waited.current = true;
    else if (waited.current && started) {
      waited.current = false;
      navigate('conversation');
    }
  }, [admission, started, navigate]);
  const workshopNote =
    !started && !admission && workshop && workshop.state !== 'open'
      ? t(`participant.live.workshopState.${workshop.state}`)
      : null;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <article className="min-w-0">
        <h1 className="text-2xl font-semibold leading-9 tracking-[-0.01em]">{simulation.title}</h1>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-muted">
          <Clock aria-hidden="true" className="size-4" />
          {t('participant.intro.meta', {
            minutes: t('common.minutes', { count: simulation.estimatedMinutes }),
            turns: simulation.maxTurns,
          })}
        </p>
        {branding.welcomeMessage && (
          <p
            className="mt-4 max-w-[65ch] whitespace-pre-line text-[15px] leading-7"
            data-testid="welcome-message"
          >
            {branding.welcomeMessage}
          </p>
        )}
        <p className="mt-4 max-w-[65ch] text-[15px] leading-7 text-ink-muted">
          {simulation.summary}
        </p>

        <section aria-labelledby="intro-role" className="mt-8">
          <h2 id="intro-role" className="text-base">
            {t('participant.intro.yourRole')}
          </h2>
          <p className="mt-1 font-medium text-plum-700">{simulation.learnerRole}</p>
          <p className="mt-2 max-w-[65ch] text-[15px] leading-7">{simulation.learnerBriefing}</p>
        </section>

        <section aria-labelledby="intro-objectives" className="mt-8">
          <h2 id="intro-objectives" className="text-base">
            {t('participant.intro.objectives')}
          </h2>
          <ul className="mt-2 max-w-[65ch] space-y-1.5 text-[15px] leading-7">
            {simulation.objectives.map((objective) => (
              <li key={objective} className="flex gap-2.5">
                <span
                  aria-hidden="true"
                  className="mt-3 size-1.5 shrink-0 rounded-full bg-plum-300"
                />
                {objective}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="intro-criteria" className="mt-8">
          <h2 id="intro-criteria" className="text-base">
            {t('participant.intro.criteria')}
          </h2>
          <p className="mt-2 text-[15px] leading-7 text-ink-muted">
            {simulation.criteria.map((criterion) => criterion.label).join(' · ')}
          </p>
        </section>

        <PrivacySection privacy={privacy} access={access} />
        {removed && (
          <Notice tone="success" className="mt-4 max-w-[65ch]">
            {t('participant.privacy.removed')}
          </Notice>
        )}
        {needsSignIn && !started && (
          <Notice
            tone="info"
            className="mt-4 max-w-[65ch]"
            title={t('participant.access.signInTitle')}
          >
            <p className="mb-3">{t('participant.access.signInBody')}</p>
            <Button asChild variant="primary" size="sm">
              <Link to={`/sign-in?next=${encodeURIComponent(pathname)}`}>
                <LogIn aria-hidden="true" className="size-4" />
                {t('participant.access.signIn')}
              </Link>
            </Button>
          </Notice>
        )}
        {workshopNote && (
          <Notice tone="info" className="mt-4 max-w-[65ch]">
            {workshopNote}
          </Notice>
        )}
        {left && !admission && (
          <Notice tone="info" className="mt-4 max-w-[65ch]">
            {t('participant.live.queue.left')}
          </Notice>
        )}
        {admission && (
          <WaitingRoom
            admission={admission}
            onLeave={() => {
              setLeft(true);
              void leaveQueue();
            }}
          />
        )}
        {error && !(askCode && CODE_ERRORS.has(error.code)) && (
          <Notice tone="error" className="mt-4 max-w-[65ch]">
            {t(`errors.${error.code}`)}
          </Notice>
        )}

        {(askAlias || askCode) && (
          <form
            id="entry-form"
            noValidate
            onSubmit={(event) => void enter(event)}
            className="mt-6 grid max-w-[65ch] gap-4 sm:grid-cols-2"
          >
            {askAlias && (
              <Field
                label={t('participant.access.alias')}
                hint={t('participant.access.aliasHint')}
                optional
              >
                {({ id, describedBy }) => (
                  <TextInput
                    id={id}
                    aria-describedby={describedBy}
                    value={alias}
                    maxLength={60}
                    autoComplete="nickname"
                    onChange={(event) => setAlias(event.target.value)}
                  />
                )}
              </Field>
            )}
            {askCode && (
              <Field
                label={t('participant.access.code')}
                hint={t('participant.access.codeHint')}
                error={codeError}
              >
                {({ id, describedBy, invalid }) => (
                  <TextInput
                    id={id}
                    aria-describedby={describedBy}
                    invalid={invalid}
                    value={code}
                    dir="ltr"
                    maxLength={32}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="font-mono tracking-widest"
                    onChange={(event) => setCode(event.target.value)}
                  />
                )}
              </Field>
            )}
          </form>
        )}

        <div className="mt-6 flex flex-wrap gap-2">
          {evaluation ? (
            <Button asChild variant="primary">
              <Link to="report">{t('participant.report.title')}</Link>
            </Button>
          ) : admission || removed || (needsSignIn && !started) ? null : (
            <Button
              variant="primary"
              loading={starting}
              {...(askAlias || askCode
                ? { type: 'submit' as const, form: 'entry-form' }
                : { onClick: () => void enter() })}
            >
              {started ? t('participant.intro.resume') : t('participant.intro.start')}
            </Button>
          )}
          {(started || evaluation) && canRestart && (
            <Button
              onClick={async () => {
                if (await restart()) navigate('conversation');
              }}
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              {t('participant.intro.restart')}
            </Button>
          )}
        </div>
        {started && <DeleteSessionAction className="mt-4" />}
      </article>

      <aside aria-labelledby="intro-character" className="lg:pt-1">
        <div className="rounded-sheet border border-rule">
          <div className="flex items-center gap-3 border-b border-rule p-4">
            <Avatar
              name={simulation.character.name}
              size="lg"
              {...(simulation.character.avatarTone
                ? { tone: simulation.character.avatarTone }
                : {})}
            />
            <div className="min-w-0">
              <h2 id="intro-character" className="text-base font-semibold">
                {simulation.character.name}
              </h2>
              <p className="text-sm text-ink-muted">{simulation.character.role}</p>
            </div>
          </div>
          <div className="p-4">
            <p className="mb-2 text-meta font-medium text-ink-muted">
              {t('participant.intro.opensWith')}
            </p>
            <blockquote className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 text-[15px] leading-7">
              <span className="text-meta tabular-nums text-ink-subtle" aria-hidden="true">
                1
              </span>
              <p>{simulation.character.openingLine}</p>
            </blockquote>
          </div>
        </div>
      </aside>
    </div>
  );
}
