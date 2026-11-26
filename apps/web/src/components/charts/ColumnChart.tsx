import { useState } from 'react';
import { useI18n } from '../../i18n/context';
import { useElementWidth } from '../../lib/use-element-width';
import { ChartFrame } from './ChartFrame';
import type { ChartDatum } from './ChartFrame';

const HEIGHT = 200;
const PAD = { top: 22, bottom: 28, side: 8 };

/** Columns from one baseline: at most 24px wide, 4px rounded data end, value on the cap. */
export function ColumnChart({
  title,
  description,
  data,
  valueLabel,
  categoryLabel,
}: {
  title: string;
  description?: string;
  data: readonly ChartDatum[];
  valueLabel: string;
  categoryLabel: string;
}) {
  const { t } = useI18n();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const plotWidth = Math.max(120, width - PAD.side * 2);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const band = plotWidth / Math.max(1, data.length);
  const barWidth = Math.min(24, band * 0.6);
  const baseline = PAD.top + plotHeight;

  const columnPath = (cx: number, h: number) => {
    const half = barWidth / 2;
    const r = Math.min(4, h, half);
    const top = baseline - h;
    return `M${cx - half},${baseline} L${cx - half},${top + r} Q${cx - half},${top} ${cx - half + r},${top} L${cx + half - r},${top} Q${cx + half},${top} ${cx + half},${top + r} L${cx + half},${baseline} Z`;
  };

  return (
    <ChartFrame
      title={title}
      description={description}
      data={data}
      valueLabel={valueLabel}
      categoryLabel={categoryLabel}
    >
      <div ref={ref} dir="ltr" className="relative w-full min-w-0">
        <svg
          width={width}
          height={HEIGHT}
          className="block"
          role="list"
          aria-label={t('charts.columnsAria', { title })}
        >
          <line
            x1={PAD.side}
            x2={PAD.side + plotWidth}
            y1={baseline}
            y2={baseline}
            stroke="var(--color-rule-strong)"
            strokeWidth={1}
          />
          {data.map((datum, index) => {
            const cx = PAD.side + band * index + band / 2;
            const h = (datum.value / max) * plotHeight;
            const isActive = active === index;
            return (
              <g
                key={datum.label}
                role="listitem"
                tabIndex={0}
                aria-label={`${datum.label}: ${datum.value}`}
                onPointerEnter={() => setActive(index)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
                className="outline-none"
              >
                <rect
                  x={cx - band / 2}
                  y={PAD.top}
                  width={band}
                  height={plotHeight}
                  fill="transparent"
                />
                {h > 0 && (
                  <path
                    d={columnPath(cx, h)}
                    fill={isActive ? 'var(--color-data-emphasis)' : 'var(--color-data)'}
                  />
                )}
                <text
                  x={cx}
                  y={baseline - h - 6}
                  textAnchor="middle"
                  className="fill-ink text-[11px] font-semibold tabular-nums"
                >
                  {datum.value}
                </text>
                <text
                  x={cx}
                  y={HEIGHT - 8}
                  textAnchor="middle"
                  className="fill-ink-subtle text-[11px] tabular-nums"
                >
                  {datum.label}
                </text>
                {isActive && (
                  <rect
                    x={cx - band / 2 + 1}
                    y={PAD.top - 2}
                    width={band - 2}
                    height={plotHeight + 4}
                    fill="none"
                    stroke="var(--color-focus)"
                    strokeWidth={1}
                    rx={4}
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </ChartFrame>
  );
}
