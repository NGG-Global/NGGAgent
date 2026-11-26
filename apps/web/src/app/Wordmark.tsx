import logoUrl from '../assets/brand/ngg-logo.png';
import { cn } from '../lib/cn';

/**
 * The NGG logo followed by the product name. The logo is used exactly as supplied
 * (source and processing notes in apps/web/brand/README.md); never redraw or recolour it.
 *
 * Its triangle is light grey, so it only reads on a dark ground: on the plum rail it sits
 * directly on the field, and on white surfaces it sits on a plum tile.
 */
export function Wordmark({
  tone = 'light',
  className,
}: {
  tone?: 'light' | 'rail';
  className?: string;
}) {
  return (
    <span dir="ltr" className={cn('inline-flex items-center gap-2.5 whitespace-nowrap', className)}>
      {tone === 'rail' ? (
        <img src={logoUrl} alt="NGG" width={34} height={40} className="h-10 w-auto shrink-0" />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-plum-900">
          <img src={logoUrl} alt="NGG" width={24} height={28} className="h-7 w-auto" />
        </span>
      )}{' '}
      <span
        className={cn(
          'text-sm font-semibold tracking-[-0.01em]',
          tone === 'rail' ? 'text-rail-ink' : 'text-ink',
        )}
      >
        Simulation Studio
      </span>
    </span>
  );
}
