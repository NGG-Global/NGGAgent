import { afterAll, describe, expect, it } from 'vitest';
import { readReports, runScenario, writeReport, writeSummary } from './harness';
import type { ScenarioReport } from './harness';
import { SCENARIOS } from './scenarios';

/**
 * Reproducible load tests (Phase 9): the real Worker app, database functions and AI
 * coordinator, with deterministic simulated providers and a single serialised database
 * connection. Run with `npm run test:load`; `LOAD_SCENARIOS=together-10,throttling-30` runs a
 * subset and `LOAD_SPEED` changes the time factor (default 30). Reports are written to
 * apps/api/load/reports/ (not committed). Mock results are not production capacity.
 */
const SPEED = Number(process.env.LOAD_SPEED ?? 30);
const only = (process.env.LOAD_SCENARIOS ?? '').split(',').filter(Boolean);
const selected = only.length > 0 ? SCENARIOS.filter((s) => only.includes(s.id)) : SCENARIOS;
const reports: ScenarioReport[] = [];

describe('workshop load (simulated providers)', () => {
  afterAll(async () => {
    // The summary covers every report in the folder, including scenarios run earlier.
    if (reports.length > 0) await writeSummary(await readReports(SCENARIOS.map((s) => s.id)));
  });

  for (const scenario of selected) {
    it(scenario.title, async () => {
      const report = await runScenario(scenario, SPEED);
      reports.push(report);
      await writeReport(report);
      console.warn(
        JSON.stringify({
          scenario: report.id,
          completion: report.completionRate,
          turns: report.turns,
          turnLatency: report.turnLatency,
          feedback: report.feedback,
          realSeconds: report.realSeconds,
        }),
      );
      // Behaviour that must hold at every size, whatever the capacity.
      for (const invariant of report.invariants) {
        expect(invariant.ok, `${invariant.name}: ${invariant.detail}`).toBe(true);
      }
      // Every participant was admitted or told plainly why not.
      expect(report.outcomes.unfinished).toBe(0);
      if (scenario.id === 'together-10') {
        // A small workshop within the configured quotas completes in full.
        expect(report.completionRate).toBe(1);
      }
      if (scenario.id === 'deployed-evaluation-ceiling-10') {
        // Feedback that no model can take stays pending: never invented.
        expect(report.feedback.ready).toBe(0);
      }
      if (scenario.id === 'waiting-room-100' || scenario.id === 'shipped-database-limit-30') {
        expect(report.peaks.waiting).toBeGreaterThan(0);
      }
    });
  }
});
