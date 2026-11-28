import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';

/**
 * Progressive disclosure for settings a beginner can skip. Closed by default unless something
 * inside needs attention; the button names what it reveals.
 */
export function Disclosure({
  topic,
  children,
  defaultOpen = false,
  forceOpen = false,
  className,
}: {
  /** What the section contains, used in "Show {topic}" / "Hide {topic}". */
  topic: string;
  children: ReactNode;
  defaultOpen?: boolean;
  /** Keeps the section open, e.g. while it holds a field with an error. */
  forceOpen?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  const expanded = open || forceOpen;
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setOpen(!expanded)}
        disabled={forceOpen}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-control text-sm font-medium text-accent transition-colors duration-150 hover:text-accent-hover disabled:cursor-default disabled:text-ink-muted"
      >
        <ChevronDown
          aria-hidden="true"
          className={cn('size-4 transition-transform duration-150', expanded && 'rotate-180')}
        />
        {t(expanded ? 'editor.showLess' : 'editor.showMore', { topic })}
      </button>
      <div id={id} hidden={!expanded} className="pt-3">
        {children}
      </div>
    </div>
  );
}
