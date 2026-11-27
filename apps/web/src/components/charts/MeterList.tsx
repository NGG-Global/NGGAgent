import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';

export interface MeterRow {
  id: string;
  label: string;
  /** Null for qualitative rows: the label and detail are shown without a bar. */
  value: number | null;
  /** Extra content under the bar (evidence, suggestion). */
  detail?: ReactNode;
}

/**
 * One bar per named row against a shared 0-100 scale, with the target drawn as a reference tick.
 * Values are printed, so the bars never carry information alone.
 */
export function MeterList({
  rows,
  target,
  label,
  emphasisId,
}: {
  rows: readonly MeterRow[];
  target?: number;
  label: string;
  /** Row drawn in the emphasis colour (e.g. the criterion being inspected). */
  emphasisId?: string | null;
}) {
  const { t } = useI18n();
  return (
    <figure className="m-0">
      <ul aria-label={label} className="divide-y divide-rule">
        {rows.map((row) => {
          const emphasised = emphasisId === row.id;
          return (
            <li key={row.id} className="py-3.5">
              {row.value === null ? (
                <span className="text-sm font-medium text-ink">{row.label}</span>
              ) : (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-2 sm:grid-cols-[minmax(10rem,14rem)_minmax(0,1fr)_3rem]">
                  <span className="text-sm font-medium text-ink">{row.label}</span>
                  <span className="order-3 col-span-2 sm:order-none sm:col-span-1">
                    <span className="relative block h-2 rounded-full bg-data-track">
                      <span
                        className={cn(
                          'absolute inset-y-0 start-0 rounded-full transition-[width] duration-200',
                          emphasised ? 'bg-data-emphasis' : 'bg-data',
                        )}
                        style={{ width: `${Math.max(0, Math.min(100, row.value))}%` }}
                      />
                      {target !== undefined && (
                        <span
                          aria-hidden="true"
                          className="absolute -inset-y-1 w-0.5 rounded-full bg-data-reference"
                          style={{ insetInlineStart: `calc(${target}% - 1px)` }}
                        />
                      )}
                    </span>
                  </span>
                  <span className="text-end text-sm font-semibold tabular-nums text-ink">
                    {row.value}
                  </span>
                </div>
              )}
              {row.detail && <div className="mt-2">{row.detail}</div>}
            </li>
          );
        })}
      </ul>
      {target !== undefined && (
        <figcaption className="mt-2 flex items-center gap-2 text-meta text-ink-muted">
          <span aria-hidden="true" className="h-3 w-0.5 rounded-full bg-data-reference" />
          {t('charts.targetLine', { value: target })}
        </figcaption>
      )}
    </figure>
  );
}
