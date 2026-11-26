import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SummaryFigure {
  label: string;
  value: string;
  /**
   * Change against the previous period. `text` is the full phrase; `shortText` (a bare signed value)
   * is what phones show, with the strip's `deltaCaption` naming the comparison once.
   */
  delta?: { text: string; shortText?: string; direction: 'up' | 'down' | 'flat'; good: boolean };
}

/** One ruled line of headline figures, set like the summary row of an observation sheet. No tiles. */
export function SummaryStrip({
  figures,
  label,
  deltaCaption,
}: {
  figures: readonly SummaryFigure[];
  label: string;
  deltaCaption?: string;
}) {
  return (
    <>
      <dl aria-label={label} className="grid grid-cols-2 gap-y-4 sm:flex sm:flex-wrap">
        {figures.map((figure) => {
          const Icon =
            figure.delta?.direction === 'up'
              ? ArrowUpRight
              : figure.delta?.direction === 'down'
                ? ArrowDownRight
                : Minus;
          return (
            <div
              key={figure.label}
              className="min-w-0 pe-4 sm:me-6 sm:border-e sm:border-rule sm:pe-6 sm:last:me-0 sm:last:border-e-0 sm:last:pe-0"
            >
              <dt className="text-meta text-ink-muted">{figure.label}</dt>
              <dd className="mt-0.5 text-xl font-semibold text-ink">{figure.value}</dd>
              {figure.delta && (
                <dd
                  className={cn(
                    'mt-0.5 flex items-start gap-1 text-meta',
                    figure.delta.direction === 'flat'
                      ? 'text-ink-muted'
                      : figure.delta.good
                        ? 'text-success'
                        : 'text-danger',
                  )}
                >
                  <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 rtl:-scale-x-100" />
                  {figure.delta.shortText ? (
                    <>
                      <span aria-hidden="true" className="tabular-nums sm:hidden">
                        {figure.delta.shortText}
                      </span>
                      <span className="sr-only sm:not-sr-only">{figure.delta.text}</span>
                    </>
                  ) : (
                    <span>{figure.delta.text}</span>
                  )}
                </dd>
              )}
            </div>
          );
        })}
      </dl>
      {deltaCaption && (
        <p aria-hidden="true" className="mt-3 text-meta text-ink-muted sm:hidden">
          {deltaCaption}
        </p>
      )}
    </>
  );
}
