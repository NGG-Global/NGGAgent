import { CircleAlert, CircleCheck, FlaskConical, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

type NoticeTone = 'info' | 'sample' | 'success' | 'warning' | 'error';

const STYLES: Record<NoticeTone, { box: string; icon: typeof Info }> = {
  info: { box: 'border-plum-200 bg-plum-50 text-ink', icon: Info },
  sample: { box: 'border-warning-rule bg-warning-bg text-ink', icon: FlaskConical },
  success: { box: 'border-success-rule bg-success-bg text-ink', icon: CircleCheck },
  warning: { box: 'border-warning-rule bg-warning-bg text-ink', icon: TriangleAlert },
  error: { box: 'border-danger-rule bg-danger-bg text-ink', icon: CircleAlert },
};

const ICON_COLOR: Record<NoticeTone, string> = {
  info: 'text-plum-500',
  sample: 'text-warning',
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-danger',
};

/** Inline message with a full border and a leading icon. */
export function Notice({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: NoticeTone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const { box, icon: Icon } = STYLES[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-sheet border px-4 py-3 text-sm', box, className)}
    >
      <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', ICON_COLOR[tone])} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && (
          <div className={cn('leading-6 text-ink-muted', title && 'mt-0.5')}>{children}</div>
        )}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}
