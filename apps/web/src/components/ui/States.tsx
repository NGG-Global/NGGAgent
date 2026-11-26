import { CloudOff, LoaderCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/context';
import type { ApiRequestError } from '../../lib/api';
import { cn } from '../../lib/cn';
import { Button } from './Button';

/** Empty states teach: what this area is for and how to fill it. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-12 text-center', className)}>
      <Icon aria-hidden="true" className="mb-3 size-7 text-plum-300" strokeWidth={1.5} />
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-md text-sm text-ink-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Page or region level error. The message comes from the error code, never the server text. */
export function ErrorState({
  error,
  onRetry,
  className,
}: {
  error: ApiRequestError;
  onRetry?: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center px-6 py-12 text-center', className)}
    >
      <CloudOff aria-hidden="true" className="mb-3 size-7 text-danger" strokeWidth={1.5} />
      <p className="text-[15px] font-semibold text-ink">{t(`errors.${error.code}`)}</p>
      {error.requestId && (
        <p className="mt-1 text-meta text-ink-muted">
          {t('errors.reference', { id: error.requestId })}
        </p>
      )}
      {onRetry && (
        <Button className="mt-4" size="sm" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('block animate-pulse rounded-[4px] bg-plum-100/70', className)}
    />
  );
}

/** Table-shaped placeholder that matches the register layout, so nothing jumps on load. */
export function SkeletonRows({ rows = 4, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-rule">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-4 px-4 py-3.5">
          <Skeleton className="h-3.5 w-14" />
          <Skeleton className="h-3.5 flex-1" />
          <Skeleton className="hidden h-3.5 w-28 md:block" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function InlineSpinner({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-ink-muted">
      <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
      {label}
    </span>
  );
}
