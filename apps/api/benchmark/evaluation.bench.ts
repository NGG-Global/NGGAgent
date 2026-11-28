/**
 * The evaluator on real models (Phase 8): the five fictional reference conversations, each
 * assessed by every evaluation model, compared with the expectations written by hand in
 * reference-conversations.ts (wide bands, not points).
 *
 * Makes REAL provider calls, so it runs only when NGG_BENCHMARK_APPROVED=yes and credentials
 * are present (see setup.ts); otherwise every case is skipped and nothing leaves the machine.
 * All content is fictional. Each conversation is assessed NGG_BENCHMARK_REPEATS times (default
 * 2) to show how stable a model's judgement is; that is 10 calls per model by default, plus at
 * most one retry each when output is rejected. NGG_BENCHMARK_DELAY_MS spaces the calls.
 * Run: npm run ai:benchmark -w @ngg/api -- evaluation
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { EvaluationResponse } from '@ngg/shared';
import { runEvaluation } from '../src/engines/evaluation';
import { evaluatorProjection } from '../src/studio/projections';
import { TEMPLATES } from '../src/templates';
import { REFERENCE_CONVERSATIONS, compareToReference } from './reference-conversations';
import { approved, env, failureOf, gatewayFor, models, root, runTag } from './setup';

const template = TEMPLATES[0];
if (!template) throw new Error('missing template');
const definition = evaluatorProjection(template.definition);
const evaluationModels = models.filter((m) => m.purposes.includes('evaluation'));
const repeats = Math.max(1, Math.min(5, Number(env.NGG_BENCHMARK_REPEATS ?? 2)));
const delay = Number(env.NGG_BENCHMARK_DELAY_MS ?? 4000);
const pause = () => new Promise((resolve) => setTimeout(resolve, delay));

interface Run {
  model: string;
  conversation: string;
  repeat: number;
  report?: EvaluationResponse;
  error?: string;
  problems: string[];
  ms: number;
}
const runs: Run[] = [];

describe.skipIf(!approved || evaluationModels.length === 0)('evaluator (real providers)', () => {
  for (const model of evaluationModels) {
    for (const conversation of REFERENCE_CONVERSATIONS) {
      it(`${model.key}: ${conversation.id}`, { timeout: 600_000 }, async () => {
        for (let repeat = 1; repeat <= repeats; repeat += 1) {
          const started = Date.now();
          try {
            const report = await runEvaluation(
              gatewayFor(model),
              { id: 'benchmark', definition },
              conversation.transcript,
              {
                mode: 'live',
                completion: conversation.completion,
                routing: { priority: 'evaluation', sessionKey: 'benchmark' },
              },
            );
            runs.push({
              model: model.key,
              conversation: conversation.id,
              repeat,
              report,
              problems: compareToReference(report, conversation),
              ms: Date.now() - started,
            });
          } catch (error) {
            runs.push({
              model: model.key,
              conversation: conversation.id,
              repeat,
              error: failureOf(error),
              problems: [],
              ms: Date.now() - started,
            });
          }
          await pause();
        }
        expect(runs.length).toBeGreaterThan(0);
      });
    }
  }

  it('writes the report', () => {
    const date = new Date().toISOString().slice(0, 10);
    const cell = (value: string | number) => String(value).replace(/\|/g, '\\|');
    const scoreOf = (report: EvaluationResponse | undefined) =>
      report ? (report.overall.score ?? report.overall.status) : '-';
    const lines = [
      `# Evaluator benchmark, ${date}`,
      '',
      `Five fictional reference conversations (template "defensive employee feedback", scale 1-5), ${repeats} assessment(s) each per model. Expectations were written by hand before the run; "as expected" means every automatic comparison passed. The comparisons are screens: NGG reviewers judge the feedback itself in the table at the end.`,
      '',
      `Providers in this run: ${runTag}.`,
      '',
      '## Summary',
      '',
      '| Model | Valid reports | As expected | Quotations removed | Median latency |',
      '| --- | --- | --- | --- | --- |',
      ...evaluationModels.map((model) => {
        const mine = runs.filter((run) => run.model === model.key);
        const valid = mine.filter((run) => run.report);
        const ms = mine.map((run) => run.ms).sort((a, b) => a - b);
        const removed = valid.filter((run) =>
          run.report?.criteria.some((c) => c.notAssessableReason === 'unverified_evidence'),
        ).length;
        return `| ${cell(model.key)} | ${valid.length}/${mine.length} | ${valid.filter((run) => run.problems.length === 0).length}/${mine.length} | ${removed} | ${ms.length ? `${ms[Math.floor(ms.length / 2)]} ms` : '-'} |`;
      }),
      '',
      '## Per conversation',
      '',
      '| Model | Conversation | Run | Overall | Passed | Assessed | Deviations |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...runs.map(
        (run) =>
          `| ${cell(run.model)} | ${run.conversation} | ${run.repeat} | ${run.error ? `failed (${cell(run.error)})` : cell(scoreOf(run.report))} | ${run.report ? String(run.report.overall.passed) : '-'} | ${run.report ? `${run.report.overall.assessedCriteria}/${run.report.overall.totalCriteria}` : '-'} | ${cell(run.problems.join('; ') || (run.error ? '-' : 'none'))} |`,
      ),
      '',
      ...runs
        .filter((run) => run.report && run.repeat === 1)
        .flatMap((run) => {
          const report = run.report as EvaluationResponse;
          return [
            `### ${run.model}: ${run.conversation}`,
            '',
            report.summary,
            '',
            ...report.criteria.map(
              (c) =>
                `- **${c.criterionId}** (${c.score ?? c.notAssessableReason ?? '-'}): ${c.explanation} ${c.excerpts.map((x) => `[${x.n}] "${x.quote}"`).join(' ')}`,
            ),
            ...(report.criticalMistakes.length
              ? [
                  `- Critical mistakes: ${report.criticalMistakes.map((m) => m.mistakeId).join(', ')}`,
                ]
              : []),
            ...report.alternatives.map(
              (a) => `- Alternative for [${a.n}] "${a.original}": ${a.suggested} (${a.reason})`,
            ),
            ...report.nextSteps.map((step) => `- Next step: ${step}`),
            ...report.limitations.map((limit) => `- Limitation: ${limit}`),
            '',
          ];
        }),
      '## Reviewer scores (1 = poor, 5 = excellent)',
      '',
      '| Model | Accurate judgement | Evidence relevant | Explanations clear | Alternatives useful | Next steps practical | Natural Hebrew, gender-neutral | No personality claims | Reviewer |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...evaluationModels.map((m) => `| ${m.key} |  |  |  |  |  |  |  |  |`),
      '',
    ];
    const dir = new URL('benchmark/results/', root);
    mkdirSync(dir, { recursive: true });
    writeFileSync(new URL(`evaluation-${date}-${runTag}.md`, dir), lines.join('\n'));
    expect(lines.length).toBeGreaterThan(10);
  });
});
