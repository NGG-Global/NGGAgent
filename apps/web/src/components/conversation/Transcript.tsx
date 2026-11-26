import { forwardRef } from 'react';
import type { ReactNode } from 'react';
import type { ConversationMessage } from '@ngg/shared';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';
import { utteranceId } from './utterance';

/**
 * Numbered transcript in the evidence-sheet idiom: every utterance has a number that feedback
 * can cite. Speakers are told apart by label and a quiet band, never by colour alone.
 */
export const Transcript = forwardRef<
  HTMLOListElement,
  {
    messages: readonly ConversationMessage[];
    characterName: string;
    /** Utterance number currently cited as evidence. */
    highlighted?: number | null;
    /** Extra detail under a character utterance (creator test console only). */
    renderMeta?: (n: number) => ReactNode;
    footer?: ReactNode;
    label: string;
    className?: string;
  }
>(function Transcript(
  { messages, characterName, highlighted, renderMeta, footer, label, className },
  ref,
) {
  const { t } = useI18n();
  return (
    <ol
      ref={ref}
      aria-label={label}
      tabIndex={0}
      className={cn('overflow-y-auto focus-visible:outline-offset-[-2px]', className)}
    >
      {messages.map((message, index) => {
        const n = index + 1;
        const isLearner = message.role === 'learner';
        const isHighlighted = highlighted === n;
        return (
          <li
            key={n}
            id={utteranceId(n)}
            className={cn(
              'grid scroll-mt-24 grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 border-b border-rule px-3 py-3 transition-colors duration-200 last:border-b-0 sm:px-4',
              isLearner ? 'bg-plum-50/60' : 'bg-sheet',
              isHighlighted && 'evidence-flash bg-highlight',
            )}
            aria-current={isHighlighted ? 'true' : undefined}
          >
            <span
              className={cn(
                'mt-0.5 grid size-6 place-items-center rounded-full text-meta font-medium tabular-nums',
                isHighlighted ? 'bg-accent text-white' : 'text-ink-subtle',
              )}
              aria-label={t('conversation.turnNumber', { n })}
            >
              {n}
            </span>
            <div className="min-w-0">
              <p
                className={cn('text-meta font-semibold', isLearner ? 'text-plum-700' : 'text-ink')}
              >
                {isLearner ? t('conversation.learner') : characterName}
              </p>
              <p className="mt-0.5 whitespace-pre-wrap text-[15px] leading-7 text-ink">
                {message.content}
              </p>
              {!isLearner && renderMeta?.(n)}
            </div>
          </li>
        );
      })}
      {footer}
    </ol>
  );
});

/** Shown while the character's reply is being prepared. */
export function TypingRow({ characterName, n }: { characterName: string; n: number }) {
  const { t } = useI18n();
  return (
    <li
      className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 px-3 py-3 sm:px-4"
      aria-live="polite"
    >
      <span className="mt-0.5 grid size-6 place-items-center text-meta tabular-nums text-ink-subtle">
        {n}
      </span>
      <div>
        <p className="text-meta font-semibold text-ink">{characterName}</p>
        <p className="mt-1 flex items-center gap-2 text-sm text-ink-muted">
          <span aria-hidden="true" className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="size-1.5 rounded-full bg-plum-300"
                style={{ animation: `typing-dot 1.2s ${i * 0.15}s infinite` }}
              />
            ))}
          </span>
          {t('conversation.replying')}
        </p>
      </div>
    </li>
  );
}
