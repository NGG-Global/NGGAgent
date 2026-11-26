import { useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useI18n } from '../../i18n/context';
import { useElementWidth } from '../../lib/use-element-width';
import { ChartFrame } from './ChartFrame';
import type { ChartDatum } from './ChartFrame';

const HEIGHT = 220;
const PAD = { top: 16, end: 44, bottom: 28, start: 34 };
const TICKS = [0, 25, 50, 75, 100];

/**
 * Single-series line on a fixed 0-100 scale with a target reference line. Time runs left to
 * right in every locale (the convention Hebrew readers expect in charts), so the plot is LTR.
 */
export function TrendChart({
  title,
  description,
  data,
  target,
  valueLabel,
  categoryLabel,
}: {
  title: string;
  description?: string;
  data: readonly ChartDatum[];
  target?: number;
  valueLabel: string;
  categoryLabel: string;
}) {
  const { t } = useI18n();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const plotWidth = Math.max(120, width - PAD.start - PAD.end);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (index: number) =>
    PAD.start + (data.length <= 1 ? plotWidth / 2 : (index / (data.length - 1)) * plotWidth);
  const y = (value: number) => PAD.top + plotHeight - (value / 100) * plotHeight;

  const points = data.map((datum, index) => [x(index), y(datum.value)] as const);
  const line = points.map(([px, py], index) => `${index === 0 ? 'M' : 'L'}${px},${py}`).join(' ');
  const area = points.length > 0 ? `${line} L${x(data.length - 1)},${y(0)} L${x(0)},${y(0)} Z` : '';
  const last = data.length - 1;
  const lastPoint = points[last];
  const labelEvery = Math.ceil(data.length / Math.max(2, Math.floor(plotWidth / 64)));
  // When the latest value sits near the target, lift its label above the point so it never collides with the target label.
  const lastValue = data[last]?.value;
  const endLabelNearTarget =
    target !== undefined && lastValue !== undefined && Math.abs(lastValue - target) < 8;

  function nearest(clientX: number, rect: DOMRect) {
    const relative = clientX - rect.left - PAD.start;
    const index = Math.round((relative / plotWidth) * (data.length - 1));
    return Math.max(0, Math.min(last, index));
  }

  function onPointerMove(event: PointerEvent<SVGRectElement>) {
    const svg = event.currentTarget.ownerSVGElement;
    if (svg) setActive(nearest(event.clientX, svg.getBoundingClientRect()));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    setActive((current) => Math.max(0, Math.min(last, (current ?? last) + step)));
  }

  const activeDatum = active !== null ? data[active] : undefined;
  const activePoint = active !== null ? points[active] : undefined;

  return (
    <ChartFrame
      title={title}
      description={description}
      data={data}
      valueLabel={valueLabel}
      categoryLabel={categoryLabel}
    >
      <div
        ref={ref}
        dir="ltr"
        tabIndex={0}
        role="group"
        aria-label={t('charts.trendAria', { title })}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        className="relative w-full min-w-0 rounded-control focus-visible:outline-offset-4"
      >
        <svg width={width} height={HEIGHT} className="block overflow-visible" aria-hidden="true">
          {TICKS.map((tick) => (
            <g key={tick}>
              <line
                x1={PAD.start}
                x2={PAD.start + plotWidth}
                y1={y(tick)}
                y2={y(tick)}
                stroke="var(--color-rule)"
                strokeWidth={1}
              />
              <text
                x={PAD.start - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-ink-subtle text-[11px] tabular-nums"
              >
                {tick}
              </text>
            </g>
          ))}
          {target !== undefined && (
            <g>
              <line
                x1={PAD.start}
                x2={PAD.start + plotWidth}
                y1={y(target)}
                y2={y(target)}
                stroke="var(--color-data-reference)"
                strokeWidth={1}
              />
              <text
                x={PAD.start + plotWidth + 6}
                y={y(target)}
                dy="0.32em"
                className="fill-ink text-[11px] font-medium"
              >
                {t('charts.target', { value: target })}
              </text>
            </g>
          )}
          <path d={area} fill="var(--color-data)" fillOpacity={0.1} />
          <path
            d={line}
            fill="none"
            stroke="var(--color-data)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {data.map((datum, index) =>
            index % labelEvery === 0 || index === last ? (
              <text
                key={datum.label}
                x={x(index)}
                y={HEIGHT - 8}
                textAnchor="middle"
                className="fill-ink-subtle text-[11px]"
              >
                {datum.label}
              </text>
            ) : null,
          )}
          {lastPoint && active === null && (
            <g>
              <circle
                cx={lastPoint[0]}
                cy={lastPoint[1]}
                r={4}
                fill="var(--color-data)"
                stroke="var(--color-sheet)"
                strokeWidth={2}
              />
              <text
                x={endLabelNearTarget ? lastPoint[0] : lastPoint[0] + 8}
                y={endLabelNearTarget ? lastPoint[1] - 12 : lastPoint[1]}
                dy={endLabelNearTarget ? 0 : '0.32em'}
                textAnchor={endLabelNearTarget ? 'middle' : 'start'}
                className="fill-ink text-[12px] font-semibold tabular-nums"
              >
                {data[last]?.value}
              </text>
            </g>
          )}
          {activePoint && (
            <g>
              <line
                x1={activePoint[0]}
                x2={activePoint[0]}
                y1={PAD.top}
                y2={PAD.top + plotHeight}
                stroke="var(--color-plum-300)"
                strokeWidth={1}
              />
              <circle
                cx={activePoint[0]}
                cy={activePoint[1]}
                r={5}
                fill="var(--color-data-emphasis)"
                stroke="var(--color-sheet)"
                strokeWidth={2}
              />
            </g>
          )}
          <rect
            x={PAD.start}
            y={PAD.top}
            width={plotWidth}
            height={plotHeight}
            fill="transparent"
            onPointerMove={onPointerMove}
            onPointerLeave={() => setActive(null)}
          />
        </svg>
        {activeDatum && activePoint && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-control border border-rule bg-sheet px-2.5 py-1.5 text-center shadow-overlay"
            style={{ left: activePoint[0], top: activePoint[1] - 10 }}
          >
            <p className="text-sm font-semibold tabular-nums text-ink">{activeDatum.value}</p>
            <p className="text-[11px] text-ink-muted">{activeDatum.label}</p>
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {activeDatum ? `${activeDatum.label}: ${activeDatum.value}` : ''}
        </p>
      </div>
    </ChartFrame>
  );
}
