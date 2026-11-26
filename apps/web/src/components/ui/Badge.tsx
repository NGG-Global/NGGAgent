import { FlaskConical, Info } from 'lucide-react';
import { Popover } from 'radix-ui';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const TONES: Record<Tone, { box: string; dot: string }> = {
  neutral: { box: 'bg-canvas text-ink-muted ring-rule-strong', dot: 'bg-ink-subtle' },
  accent: { box: 'bg-magenta-50 text-magenta-700 ring-magenta-200', dot: 'bg-magenta-500' },
  success: { box: 'bg-success-bg text-success ring-success-rule', dot: 'bg-success' },
  warning: { box: 'bg-warning-bg text-warning ring-warning-rule', dot: 'bg-warning' },
  danger: { box: 'bg-danger-bg text-danger ring-danger-rule', dot: 'bg-danger' },
  info: { box: 'bg-plum-50 text-plum-700 ring-plum-200', dot: 'bg-plum-500' },
};

/** Status is always text plus a dot, never colour alone. */
export function Badge({
  tone = 'neutral',
  dot = true,
  children,
  className,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const style = TONES[tone];
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-meta font-medium ring-1 ring-inset',
        style.box,
        className,
      )}
    >
      {dot && (
        <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', style.dot)} />
      )}
      {children}
    </span>
  );
}

/**
 * Marks illustrative sample data. With `detail`, the tag becomes a button that opens the
 * explanation in a popover, so pages need no separate notice box.
 */
export function SampleTag({
  detail,
  label,
  className,
}: {
  detail?: string;
  label?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const classes = cn(
    'inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full bg-warning-bg px-2 text-meta font-medium text-warning ring-1 ring-inset ring-warning-rule',
    className,
  );
  const content = (
    <>
      <FlaskConical aria-hidden="true" className="size-3.5" />
      {label ?? t('sample.tag')}
    </>
  );
  if (!detail) {
    return (
      <span title={t('sample.explanation')} className={classes}>
        {content}
      </span>
    );
  }
  return (
    <Popover.Root>
      <Popover.Trigger
        className={cn(classes, 'cursor-pointer transition-colors hover:bg-warning-rule/40')}
      >
        {content}
        <Info aria-hidden="true" className="size-3.5 opacity-70" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          align="start"
          className="z-50 max-w-80 rounded-sheet border border-rule bg-sheet p-3 text-sm leading-6 text-ink shadow-overlay"
        >
          {detail}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A short reference code such as SIM-001, set in tabular figures and kept left-to-right. */
export function RefCode({ children, className }: { children: string; className?: string }) {
  return (
    <span
      dir="ltr"
      className={cn(
        'inline-block whitespace-nowrap font-medium tabular-nums text-ink-muted',
        className,
      )}
    >
      {children}
    </span>
  );
}
