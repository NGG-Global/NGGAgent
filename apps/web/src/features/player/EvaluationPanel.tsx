import { CircleCheck, TriangleAlert } from 'lucide-react';
import type { EvaluationResponse, PublicSimulation } from '@ngg/shared';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { useI18n } from '../../i18n/context';

function ScoreBar({ score }: { score: number }) {
  const color = score >= 75 ? 'bg-emerald-600' : score >= 60 ? 'bg-amber-500' : 'bg-red-500';
  return (
    <div aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${score}%` }} />
    </div>
  );
}

export function EvaluationPanel({
  evaluation,
  simulation,
}: {
  evaluation: EvaluationResponse;
  simulation: PublicSimulation;
}) {
  const { t } = useI18n();
  const labels = new Map(simulation.criteria.map((criterion) => [criterion.id, criterion.label]));

  return (
    <section aria-labelledby="evaluation-heading" className="space-y-4">
      <h2 id="evaluation-heading" className="text-xl font-semibold">
        {t('evaluation.title')}
      </h2>

      {evaluation.generation.simulated && (
        <Alert tone="warning">{t('evaluation.simulatedNotice')}</Alert>
      )}

      <Card className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="text-center sm:w-40">
          <p className="text-sm text-slate-500">{t('evaluation.overall')}</p>
          <p className="text-4xl font-bold text-slate-900" data-testid="overall-score">
            {evaluation.overallScore}
          </p>
          <p className="text-xs text-slate-500">
            {t('evaluation.passingScore', { score: evaluation.passingScore })}
          </p>
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <Badge tone={evaluation.passed ? 'success' : 'warning'}>
            {evaluation.passed ? (
              <CircleCheck aria-hidden="true" className="size-3.5" />
            ) : (
              <TriangleAlert aria-hidden="true" className="size-3.5" />
            )}
            {evaluation.passed ? t('evaluation.passed') : t('evaluation.notPassed')}
          </Badge>
          <h3 className="sr-only">{t('evaluation.summary')}</h3>
          <p className="leading-relaxed text-slate-700">{evaluation.summary}</p>
        </div>
      </Card>

      <ul className="space-y-3">
        {evaluation.criteria.map((criterion) => (
          <li key={criterion.criterionId}>
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-semibold">
                  {labels.get(criterion.criterionId) ?? criterion.criterionId}
                </h3>
                <span className="text-sm font-medium text-slate-700">
                  {t('evaluation.scoreOutOf', { score: criterion.score })}
                </span>
              </div>
              <ScoreBar score={criterion.score} />
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="font-medium text-slate-500">{t('evaluation.evidence')}</dt>
                  <dd className="mt-1 text-slate-700">{criterion.evidence}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">{t('evaluation.suggestion')}</dt>
                  <dd className="mt-1 text-slate-700">{criterion.suggestion}</dd>
                </div>
              </dl>
            </Card>
          </li>
        ))}
      </ul>

      <div className="grid gap-4 md:grid-cols-2">
        {[
          { title: t('evaluation.strengths'), items: evaluation.strengths },
          { title: t('evaluation.improvements'), items: evaluation.improvements },
        ].map(
          (group) =>
            group.items.length > 0 && (
              <Card key={group.title}>
                <h3 className="mb-2 font-semibold">{group.title}</h3>
                <ul className="list-disc space-y-1 ps-5 text-sm text-slate-700">
                  {group.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </Card>
            ),
        )}
      </div>
    </section>
  );
}
