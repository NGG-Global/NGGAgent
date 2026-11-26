import { useMemo, useState } from 'react';
import { ColumnChart } from '../../components/charts/ColumnChart';
import { MeterList } from '../../components/charts/MeterList';
import { SummaryStrip } from '../../components/charts/SummaryStrip';
import { TrendChart } from '../../components/charts/TrendChart';
import { Badge, SampleTag } from '../../components/ui/Badge';
import { SegmentedControl } from '../../components/ui/Choice';
import { Field, Select } from '../../components/ui/Field';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { useI18n } from '../../i18n/context';
import { formatDate, formatPercent, formatShortDate, isolateLtr } from '../../lib/format';
import { usePageTitle } from '../../lib/use-page-title';
import { ANALYTICS_SIMULATIONS, sampleAnalytics } from '../../sample-data';
import type { AnalyticsPeriod } from '../../sample-data';

export function AnalyticsPage() {
  const { t, locale, formatNumber } = useI18n();
  usePageTitle(t('analytics.title'));
  const [simulationId, setSimulationId] = useState<string>(ANALYTICS_SIMULATIONS[0].id);
  const [period, setPeriod] = useState<AnalyticsPeriod>('last30');
  const data = useMemo(() => sampleAnalytics(simulationId, period), [simulationId, period]);
  const simulationTitle = ANALYTICS_SIMULATIONS.find((s) => s.id === simulationId)?.title ?? '';

  const signed = (value: number, format: (n: number) => string) =>
    isolateLtr(`${value > 0 ? '+' : ''}${format(value)}`);
  const delta = (
    current: number,
    previous: number,
    format: (n: number) => string,
    higherIsGood = true,
  ) => {
    const diff = current - previous;
    if (Math.abs(diff) < 1e-9)
      return { text: t('analytics.noChange'), direction: 'flat' as const, good: true };
    return {
      text: t('analytics.delta', { value: signed(diff, format) }),
      shortText: signed(diff, format),
      direction: diff > 0 ? ('up' as const) : ('down' as const),
      good: diff > 0 === higherIsGood,
    };
  };

  return (
    <>
      <PageHeader
        title={t('analytics.title')}
        description={t('analytics.description')}
        meta={<SampleTag detail={t('analytics.sampleNotice')} />}
      />

      <section
        aria-label={t('analytics.filtersLabel')}
        className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <Field label={t('analytics.simulation')} className="sm:w-80">
          {({ id }) => (
            <Select
              id={id}
              value={simulationId}
              onChange={(event) => setSimulationId(event.target.value)}
            >
              {ANALYTICS_SIMULATIONS.map((simulation) => (
                <option key={simulation.id} value={simulation.id}>
                  {simulation.title}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="space-y-1.5">
          <p className="text-sm font-medium" aria-hidden="true">
            {t('analytics.period')}
          </p>
          <SegmentedControl<AnalyticsPeriod>
            legend={t('analytics.period')}
            value={period}
            onChange={setPeriod}
            options={(['last30', 'last90', 'all'] as const).map((value) => ({
              value,
              label: t(`analytics.periods.${value}`),
            }))}
          />
        </div>
      </section>

      <div className="space-y-6">
        <Sheet bodyClassName="divide-y divide-rule">
          <div className="p-4 sm:p-5">
            <SummaryStrip
              label={t('analytics.summary')}
              deltaCaption={t('analytics.deltaCaption')}
              figures={[
                {
                  label: t('analytics.figures.sessions'),
                  value: formatNumber(data.summary.sessions),
                  delta: delta(data.summary.sessions, data.previous.sessions, formatNumber),
                },
                {
                  label: t('analytics.figures.average'),
                  value: formatNumber(data.summary.average),
                  delta: delta(data.summary.average, data.previous.average, formatNumber),
                },
                {
                  label: t('analytics.figures.passRate'),
                  value: formatPercent(data.summary.passRate, locale),
                  delta: delta(
                    Math.round(data.summary.passRate * 100),
                    Math.round(data.previous.passRate * 100),
                    (n) => `${n}%`,
                  ),
                },
                {
                  label: t('analytics.figures.duration'),
                  value: t('analytics.minutesValue', { value: data.summary.medianMinutes }),
                  delta: delta(
                    data.summary.medianMinutes,
                    data.previous.medianMinutes,
                    formatNumber,
                    false,
                  ),
                },
              ]}
            />
          </div>

          <div className="grid xl:grid-cols-2 [&>*]:min-w-0">
            <div className="p-4 sm:p-5">
              <TrendChart
                title={t('analytics.trendTitle')}
                description={t('analytics.trendDescription')}
                data={data.trend.map((point) => ({
                  label: formatShortDate(point.week, locale),
                  value: point.value,
                }))}
                target={data.target}
                valueLabel={t('analytics.score')}
                categoryLabel={t('analytics.week')}
              />
            </div>
            <div className="border-t border-rule p-4 sm:p-5 xl:border-s xl:border-t-0">
              <ColumnChart
                title={t('analytics.distributionTitle')}
                description={t('analytics.distributionDescription')}
                data={data.distribution.map((bucket) => ({
                  label: bucket.bucket,
                  value: bucket.value,
                }))}
                valueLabel={t('analytics.count')}
                categoryLabel={t('analytics.bucket')}
              />
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <p className="text-[15px] font-semibold">{t('analytics.criteriaTitle')}</p>
            <p className="mb-1 text-meta text-ink-muted">
              {t('analytics.criteriaDescription')} · {simulationTitle}
            </p>
            <MeterList
              label={t('analytics.criteriaTitle')}
              rows={data.criteria.map((criterion) => ({
                id: criterion.id,
                label: criterion.label,
                value: criterion.value,
              }))}
              target={data.target}
            />
          </div>
        </Sheet>

        <Sheet title={t('analytics.recentTitle')}>
          <Table label={t('analytics.recentRegister')}>
            <THead>
              <Th>{t('analytics.recentColumns.participant')}</Th>
              <Th className="hidden md:table-cell">{t('analytics.recentColumns.simulation')}</Th>
              <Th>{t('analytics.recentColumns.date')}</Th>
              <Th className="text-end">{t('analytics.recentColumns.score')}</Th>
              <Th>{t('analytics.recentColumns.result')}</Th>
            </THead>
            <tbody>
              {data.recent.map((session) => (
                <Tr key={session.id}>
                  <Td>
                    <span dir="ltr" className="font-medium tabular-nums">
                      {session.participant}
                    </span>
                  </Td>
                  <Td className="hidden text-ink-muted md:table-cell">{simulationTitle}</Td>
                  <Td className="whitespace-nowrap tabular-nums text-ink-muted">
                    {formatDate(session.date, locale)}
                  </Td>
                  <Td className="text-end font-semibold tabular-nums">{session.score}</Td>
                  <Td>
                    <Badge tone={session.score >= data.target ? 'success' : 'warning'}>
                      {session.score >= data.target
                        ? t('analytics.passed')
                        : t('analytics.notPassed')}
                    </Badge>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Sheet>
      </div>
    </>
  );
}
