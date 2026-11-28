import { Clock, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Notice } from '../../components/ui/Notice';
import { useI18n } from '../../i18n/context';
import { usePageTitle } from '../../lib/use-page-title';
import { useParticipantSession } from './session-context';

export function IntroPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { simulation, started, evaluation, restart, begin, canRestart, error } =
    useParticipantSession();
  const [starting, setStarting] = useState(false);
  usePageTitle(simulation.title);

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

        <Notice tone="info" className="mt-8 max-w-[65ch]">
          {t('participant.intro.privacy')}
        </Notice>
        {error && (
          <Notice tone="error" className="mt-4 max-w-[65ch]">
            {t(`errors.${error.code}`)}
          </Notice>
        )}

        <div className="mt-6 flex flex-wrap gap-2">
          {evaluation ? (
            <Button asChild variant="primary">
              <Link to="report">{t('participant.report.title')}</Link>
            </Button>
          ) : (
            <Button
              variant="primary"
              loading={starting}
              onClick={async () => {
                setStarting(true);
                const ready = await begin();
                setStarting(false);
                if (ready) navigate('conversation');
              }}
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
