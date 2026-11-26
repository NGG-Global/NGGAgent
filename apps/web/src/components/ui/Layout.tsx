import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../../lib/cn';

export function PageHeader({
  title,
  description,
  actions,
  meta,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Small inline facts after the title, e.g. a sample-data tag. */
  meta?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold leading-8 tracking-[-0.01em]">{title}</h1>
          {meta}
        </div>
        {description && (
          <p className="mt-1 max-w-[65ch] text-sm text-ink-on-canvas">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The one container: a white sheet with hairline rules. Never nested. */
export function Sheet({
  title,
  actions,
  meta,
  children,
  className,
  bodyClassName,
  as: As = 'section',
  labelledBy,
}: {
  title?: string;
  actions?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  as?: 'section' | 'div' | 'aside';
  labelledBy?: string;
}) {
  const headingId = labelledBy ?? (title ? `sheet-${title.replace(/\s+/g, '-')}` : undefined);
  return (
    <As
      aria-labelledby={title ? headingId : undefined}
      className={cn('rounded-sheet border border-rule bg-sheet', className)}
    >
      {(title || actions) && (
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-rule px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            {title && (
              <h2 id={headingId} className="text-[15px] font-semibold">
                {title}
              </h2>
            )}
            {meta}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </As>
  );
}

/** Back navigation for full-screen pages. The arrow points to where "back" is in the reading direction. */
export function BackLink({
  to,
  children,
  className,
}: {
  to: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      to={to}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-sm font-medium text-ink-muted transition-colors hover:bg-plum-50 hover:text-ink',
        className,
      )}
    >
      <ArrowRight aria-hidden="true" className="size-4 ltr:rotate-180" />
      {children}
    </Link>
  );
}

/** Definition list rendered as label/value rows. */
export function FactList({
  items,
  className,
}: {
  items: readonly { label: string; value: ReactNode }[];
  className?: string;
}) {
  return (
    <dl className={cn('divide-y divide-rule', className)}>
      {items.map((item) => (
        <div key={item.label} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-sm text-ink-muted">{item.label}</dt>
          <dd className="text-end text-sm font-medium text-ink">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
