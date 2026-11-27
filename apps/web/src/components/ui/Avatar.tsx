import type { AvatarTone } from '@ngg/shared';
import { cn } from '../../lib/cn';

/** White initials on these fills: 5.9:1 (magenta) to 16.3:1 (plum). */
const TONES: Record<AvatarTone, string> = {
  plum: 'bg-plum-900',
  magenta: 'bg-accent',
  violet: 'bg-plum-500',
  graphite: 'bg-ink-muted',
};

/** Initials for a simulated character. Characters have no photos: they are fictional. */
export function Avatar({
  name,
  size = 'md',
  tone = 'plum',
  className,
}: {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  tone?: AvatarTone;
  className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('');
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 place-items-center rounded-full font-semibold text-white',
        TONES[tone],
        size === 'sm' && 'size-8 text-meta',
        size === 'md' && 'size-10 text-sm',
        size === 'lg' && 'size-14 text-lg',
        className,
      )}
    >
      {initials}
    </span>
  );
}
