import { cn } from '../lib/cn';

/**
 * Typographic wordmark. No approved NGG logo file exists yet (see docs/MANUAL_ACTIONS.md),
 * so the name is set in type rather than imitating a mark.
 */
export function Wordmark({
  tone = 'light',
  size = 'md',
  className,
}: {
  tone?: 'light' | 'rail';
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <span
      dir="ltr"
      className={cn('inline-flex items-baseline gap-1.5 whitespace-nowrap', className)}
    >
      <span
        className={cn(
          'font-extrabold tracking-[-0.03em]',
          size === 'md' ? 'text-lg' : 'text-base',
          tone === 'rail' ? 'text-white' : 'text-plum-900',
        )}
      >
        NGG
      </span>
      <span
        className={cn(
          'font-medium tracking-[-0.01em]',
          size === 'md' ? 'text-sm' : 'text-meta',
          tone === 'rail' ? 'text-rail-muted' : 'text-ink-muted',
        )}
      >
        Simulation Studio
      </span>
    </span>
  );
}
