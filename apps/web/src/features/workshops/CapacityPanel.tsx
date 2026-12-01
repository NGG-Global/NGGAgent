import type { CapacityEstimate, FigureSource } from '@ngg/shared';
import { Badge } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { FactList } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { useI18n } from '../../i18n/context';
import { formatDate, formatPercent } from '../../lib/format';

const VERDICT_TONE: Record<CapacityEstimate['verdict'], Tone> = {
  fits: 'success',
  tight: 'warning',
  exceeds: 'danger',
};
const SOURCE_TONE: Record<FigureSource, Tone> = {
  configured: 'neutral',
  observed: 'info',
  measured: 'accent',
  estimated: 'neutral',
};

/** One label for where a figure comes from; the four sources are never merged. */
export function SourceBadge({ source }: { source: FigureSource }) {
  const { t } = useI18n();
  return <Badge tone={SOURCE_TONE[source]}>{t(`workshops.estimate.source.${source}`)}</Badge>;
}

/**
 * A capacity estimate: the conservative verdict first, then the warnings, the expected demand,
 * every constraint with the source of its limit, the approved models and the recorded
 * measurements. Configured, observed, measured and estimated figures stay apart, and the
 * footer says plainly that nominal quotas are not usable capacity.
 */
export function CapacityPanel({ estimate }: { estimate: CapacityEstimate }) {
  const { t, locale } = useI18n();
  const number = (value: number) =>
    new Intl.NumberFormat(locale === 'he' ? 'he-IL' : 'en-GB', {
      maximumFractionDigits: 1,
    }).format(value);
  const { demand, capacity } = estimate;

  return (
    <div className="divide-y divide-rule">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={VERDICT_TONE[estimate.verdict]} dot>
            {t(`workshops.estimate.verdict.${estimate.verdict}`)}
          </Badge>
        </div>
        <p className="text-[15px] leading-7" data-testid="capacity-summary">
          {t('workshops.estimate.summary', {
            simultaneous: capacity.simultaneousParticipants,
            today: capacity.participantsToday,
          })}
          {capacity.binding &&
            ` ${t('workshops.estimate.binding', {
              constraint: t(`workshops.estimate.constraint.${capacity.binding}`),
            })}`}
        </p>
        {estimate.warnings.length > 0 && (
          <Notice tone="warning" title={t('workshops.estimate.warningsTitle')}>
            <ul className="list-disc space-y-1 ps-5">
              {estimate.warnings.map((warning) => (
                <li key={warning}>{t(`workshops.estimate.warning.${warning}`)}</li>
              ))}
            </ul>
          </Notice>
        )}
      </div>

      <section aria-labelledby="estimate-demand" className="p-4">
        <h3 id="estimate-demand" className="text-sm font-semibold">
          {t('workshops.estimate.demandTitle')}
        </h3>
        <FactList
          className="mt-1"
          items={[
            {
              label: t('workshops.estimate.demand.average'),
              value: number(demand.averageRequestsPerMinute),
            },
            {
              label: t('workshops.estimate.demand.peak'),
              value: number(demand.peakRequestsPerMinute),
            },
            {
              label: t('workshops.estimate.demand.evaluationPeak'),
              value: number(demand.evaluationPeakPerMinute),
            },
            {
              label: t('workshops.estimate.demand.dialogue'),
              value: number(demand.dialogueRequests),
            },
            {
              label: t('workshops.estimate.demand.evaluations'),
              value: number(demand.evaluationRequests),
            },
            { label: t('workshops.estimate.demand.total'), value: number(demand.totalRequests) },
            {
              label: t('workshops.estimate.demand.perTurn'),
              value: `${number(demand.perTurn.inputTokens)} / ${number(demand.perTurn.outputTokens)}`,
            },
            {
              label: t('workshops.estimate.demand.perEvaluation'),
              value: `${number(demand.perEvaluation.inputTokens)} / ${number(demand.perEvaluation.outputTokens)}`,
            },
            {
              label: t('workshops.estimate.demand.tokens'),
              value: `${number(demand.inputTokens)} / ${number(demand.outputTokens)}`,
            },
          ]}
        />
      </section>

      <section aria-labelledby="estimate-constraints" className="min-w-0">
        <div className="px-4 pt-4">
          <h3 id="estimate-constraints" className="text-sm font-semibold">
            {t('workshops.estimate.constraintsTitle')}
          </h3>
          <p className="mt-1 text-meta text-ink-muted">{t('workshops.estimate.sourceHelp')}</p>
        </div>
        <Table label={t('workshops.estimate.constraintsTitle')}>
          <THead>
            <Th>{t('workshops.estimate.columns.constraint')}</Th>
            <Th className="text-end">{t('workshops.estimate.columns.demand')}</Th>
            <Th className="text-end">{t('workshops.estimate.columns.limit')}</Th>
            <Th>{t('workshops.estimate.columns.source')}</Th>
          </THead>
          <tbody>
            {estimate.constraints.map((c) => (
              <Tr key={c.id}>
                <Td>
                  <span className="flex flex-wrap items-center gap-2">
                    {t(`workshops.estimate.constraint.${c.id}`)}
                    {c.exceeded && <Badge tone="danger">{t('workshops.estimate.exceeded')}</Badge>}
                  </span>
                </Td>
                <Td className="text-end tabular-nums">{number(c.demand)}</Td>
                <Td className="text-end tabular-nums">
                  {c.limit === null ? t('workshops.estimate.noLimit') : number(c.limit)}
                </Td>
                <Td>
                  <SourceBadge source={c.source} />
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </section>

      <section aria-labelledby="estimate-models" className="min-w-0">
        <h3 id="estimate-models" className="px-4 pt-4 text-sm font-semibold">
          {t('workshops.estimate.modelsTitle')}
        </h3>
        <Table label={t('workshops.estimate.modelsTitle')}>
          <THead>
            <Th>{t('workshops.estimate.modelColumns.model')}</Th>
            <Th>{t('workshops.estimate.modelColumns.configured')}</Th>
            <Th>{t('workshops.estimate.modelColumns.observed')}</Th>
            <Th>{t('workshops.estimate.modelColumns.estimated')}</Th>
          </THead>
          <tbody>
            {estimate.models.map((m) => (
              <Tr key={m.modelKey}>
                <Td>
                  <span className="block font-medium">{m.label}</span>
                  <span className="text-meta text-ink-muted">
                    {m.provider} ·{' '}
                    {m.purposes.map((p) => t(`workshops.estimate.purposes.${p}`)).join(', ')}
                  </span>
                </Td>
                <Td className="tabular-nums">
                  {`${m.configured.rpm ?? '—'} / ${m.configured.rpd ?? '—'}`}
                </Td>
                <Td className="tabular-nums text-ink-muted">
                  {m.observed
                    ? m.observed.available
                      ? t('workshops.estimate.observedValue', {
                          requests: m.observed.dayRequests,
                          latency:
                            m.observed.latencyP95Ms === null
                              ? '—'
                              : t('workshops.dashboard.service.seconds', {
                                  value: number(m.observed.latencyP95Ms / 1000),
                                }),
                        })
                      : t('workshops.estimate.unavailable')
                    : t('workshops.estimate.notObserved')}
                </Td>
                <Td className="tabular-nums">
                  {m.estimated.tooLarge
                    ? t('workshops.estimate.tooLarge')
                    : `${number(m.estimated.requestsPerMinute)} / ${number(m.estimated.requestsToday)}`}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </section>

      <section aria-labelledby="estimate-measurements" className="p-4">
        <h3 id="estimate-measurements" className="text-sm font-semibold">
          {t('workshops.estimate.measurementsTitle')}
        </h3>
        <FactList
          className="mt-1"
          items={estimate.measurements.map((m) => ({
            label: t(`workshops.estimate.measurement.${m.id}`),
            value: (
              <span className="flex flex-wrap items-center justify-end gap-2">
                <span className="tabular-nums">{number(m.value)}</span>
                <span className="text-meta font-normal text-ink-muted">
                  {t('workshops.estimate.measuredAt', { date: formatDate(m.measuredAt, locale) })}
                </span>
              </span>
            ),
          }))}
        />
      </section>

      <p className="p-4 text-meta leading-5 text-ink-muted">
        {t('workshops.estimate.disclaimer', {
          safety: formatPercent(estimate.supply.safetyFactor, locale),
        })}
      </p>
    </div>
  );
}
