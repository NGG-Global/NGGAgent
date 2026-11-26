import { Table2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/context';

export interface ChartDatum {
  label: string;
  value: number;
}

/** Title, the chart, and a table view of the same numbers, so no value depends on hovering. */
export function ChartFrame({
  title,
  description,
  data,
  valueLabel,
  categoryLabel,
  children,
}: {
  title: string;
  description?: string;
  data: readonly ChartDatum[];
  valueLabel: string;
  categoryLabel: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();
  return (
    <figure className="m-0 min-w-0">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <figcaption className="text-[15px] font-semibold">{title}</figcaption>
          {description && <p className="text-meta text-ink-muted">{description}</p>}
        </div>
        <button
          type="button"
          onClick={() => setShowTable((value) => !value)}
          aria-expanded={showTable}
          aria-controls={tableId}
          className="inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-meta font-medium text-ink-muted transition-colors hover:bg-plum-50 hover:text-ink"
        >
          <Table2 aria-hidden="true" className="size-4" />
          {showTable ? t('charts.hideTable') : t('charts.showTable')}
        </button>
      </div>
      {children}
      <div id={tableId} hidden={!showTable} className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-rule text-meta text-ink-subtle">
              <th scope="col" className="py-2 text-start font-medium">
                {categoryLabel}
              </th>
              <th scope="col" className="py-2 text-end font-medium">
                {valueLabel}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map((datum) => (
              <tr key={datum.label} className="border-b border-rule last:border-0">
                <td className="py-1.5">{datum.label}</td>
                <td className="py-1.5 text-end tabular-nums">{datum.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
