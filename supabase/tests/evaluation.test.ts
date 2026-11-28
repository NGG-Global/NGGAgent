import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PERMISSION_DENIED,
  asApi,
  asSupabase,
  createLink,
  createMember,
  createOrg,
  createPublishedSimulation,
  one,
  openProject,
  participant,
  sqlState,
  startSession,
} from './harness';
import type { PublishedSimulation, Sql, StartedSession, TestDatabase } from './harness';

/**
 * Migration 9: evaluator version on results, creator-run evaluation, human review with
 * append-only audit history and base-revision conflicts, and quotation redaction once the
 * transcript is deleted under the retention policy.
 */

const GENERATION = '{"mode":"live","provider":"mock","model":"m","simulated":true}';

/** A fictional v2 report as the API stores it (shape only; the database does not parse it). */
function report(score: number, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 2,
    evaluatorVersion: 'evaluator-2026.11-2',
    mode: 'scored',
    scale: { min: 1, max: 5 },
    overall: { status: 'assessed', score, passingScore: 70, passed: score >= 70 },
    criteria: [
      {
        criterionId: 'listening',
        score: 4,
        excerpts: [{ n: 2, quote: 'מה הכי מקשה עליך השבוע?' }],
        reviewed: false,
      },
    ],
    criticalMistakes: [{ mistakeId: 'threat', excerpts: [{ n: 4, quote: 'זה האחרון' }] }],
    alternatives: [{ n: 4, original: 'זה האחרון', suggested: 'בואו נבין יחד', reason: 'r' }],
    evidenceRemoved: false,
    review: null,
    ...overrides,
  };
}

const finish = (db: Sql, session: StartedSession) =>
  asApi(
    db,
    participant(session),
    (tx) => tx.query(`select ngg_simulation.finish_session('participant')`),
    { commit: true },
  );

const store = (db: Sql, user: string, sessionId: string, score = 75) =>
  asApi(
    db,
    { user },
    async (tx) =>
      one(
        await tx.query<{ id: string }>(
          `select ngg_simulation.store_session_evaluation($1, $2, $3, $4, '[]', $5) as id`,
          [sessionId, JSON.stringify(report(score)), score, score >= 70, GENERATION],
        ),
      ).id,
    { commit: true },
  );

const review = (
  db: Sql,
  user: string,
  evaluationId: string,
  base: number,
  options: { score?: number; reason?: string; changes?: unknown[] } = {},
) =>
  asApi(
    db,
    { user },
    async (tx) =>
      one(
        await tx.query<{ revision: number }>(
          `select ngg_simulation.review_session_evaluation($1, $2, $3, $4, $5, '[]', $6, $7) as revision`,
          [
            evaluationId,
            base,
            JSON.stringify(
              report(options.score ?? 60, { review: { revision: base + 1, reviewedAt: 'x' } }),
            ),
            options.score ?? 60,
            (options.score ?? 60) >= 70,
            JSON.stringify(
              options.changes ?? [{ criterionId: 'listening', field: 'score', from: 4, to: 3 }],
            ),
            options.reason ?? 'הציטוט אינו מבסס הקשבה מלאה.',
          ],
        ),
      ).revision,
    { commit: true },
  );

describe('evaluation results and reviews (migration 9)', () => {
  let db: TestDatabase;
  let orgA: string;
  let orgB: string;
  let adminA: string;
  let creatorA: string;
  let viewerA: string;
  let creatorB: string;
  let sim: PublishedSimulation;

  beforeAll(async () => {
    db = await openProject();
    orgA = await createOrg(db, 'evaluation-a');
    orgB = await createOrg(db, 'evaluation-b');
    adminA = await createMember(db, orgA, 'org_admin');
    creatorA = await createMember(db, orgA, 'creator');
    viewerA = await createMember(db, orgA, 'viewer');
    creatorB = await createMember(db, orgB, 'creator');
    sim = await createPublishedSimulation(db, orgA, 'evaluation-main');
  });
  afterAll(() => db.close());

  const newSession = async () => startSession(db, (await createLink(db, orgA, sim)).hash);

  it('records the evaluator version of every stored report', async () => {
    const session = await newSession();
    await asApi(
      db,
      participant(session),
      (tx) =>
        tx.query(`select ngg_simulation.record_session_report($1, 75, true, '[]', $2)`, [
          JSON.stringify(report(75)),
          GENERATION,
        ]),
      { commit: true },
    );
    const row = one(
      await db.query<{ evaluator_version: string; review_revision: number }>(
        `select evaluator_version, review_revision from ngg_simulation.evaluation_results where session_id = $1`,
        [session.sessionId],
      ),
    );
    expect(row).toEqual({ evaluator_version: 'evaluator-2026.11-2', review_revision: 0 });
  });

  it('lets creators evaluate a finished session once, and nobody outside the organisation', async () => {
    const session = await newSession();
    expect(await sqlState(store(db, creatorA, session.sessionId))).toBe('NG409');

    await finish(db, session);
    expect(await sqlState(store(db, viewerA, session.sessionId))).toBe('NG404');
    expect(await sqlState(store(db, creatorB, session.sessionId))).toBe('NG404');
    expect(
      await sqlState(
        asApi(db, participant(session), (tx) =>
          tx.query(
            `select ngg_simulation.store_session_evaluation($1, '{}', null, null, '[]', null)`,
            [session.sessionId],
          ),
        ),
      ),
    ).toBe('NG404');

    const first = await store(db, creatorA, session.sessionId);
    const second = await store(db, adminA, session.sessionId, 20);
    expect(second).toBe(first);
    const row = one(
      await db.query<{ overall_score: string; evaluator_version: string }>(
        `select overall_score, evaluator_version from ngg_simulation.evaluation_results where id = $1`,
        [first],
      ),
    );
    expect(Number(row.overall_score)).toBe(75);
    const audit = await db.query<{ action: string }>(
      `select action from ngg_simulation.audit_events where target_id = $1`,
      [first],
    );
    expect(audit.map((a) => a.action)).toContain('evaluation.create');
  });

  it('keeps the original report, an append-only history and refuses a stale review', async () => {
    const session = await newSession();
    await finish(db, session);
    const id = await store(db, creatorA, session.sessionId, 80);

    expect(await sqlState(review(db, viewerA, id, 0))).toBe('NG404');
    expect(await sqlState(review(db, creatorB, id, 0))).toBe('NG404');
    expect(await sqlState(review(db, creatorA, id, 0, { reason: '  ' }))).toBe('NG422');
    expect(await sqlState(review(db, creatorA, id, 0, { changes: [] }))).toBe('NG422');

    expect(await review(db, creatorA, id, 0, { score: 60 })).toBe(1);
    // A second reviewer who still sees revision 0 is refused instead of overwriting.
    expect(await sqlState(review(db, adminA, id, 0, { score: 90 }))).toBe('NG409');
    expect(await review(db, adminA, id, 1, { score: 65, reason: 'תיקון נוסף אחרי בדיקה.' })).toBe(
      2,
    );

    const result = one(
      await db.query<{
        overall_score: string;
        passed: boolean;
        review_revision: number;
        original: { overall: { score: number } };
        current: { overall: { score: number } };
      }>(
        `select overall_score, passed, review_revision, original_report as original, report as current
           from ngg_simulation.evaluation_results where id = $1`,
        [id],
      ),
    );
    expect(Number(result.overall_score)).toBe(65);
    expect(result.passed).toBe(false);
    expect(result.review_revision).toBe(2);
    expect(result.original.overall.score).toBe(80);
    expect(result.current.overall.score).toBe(65);

    const history = await asApi(db, { user: creatorA }, (tx) =>
      tx.query<{ revision: number; reviewer_user_id: string; reason: string }>(
        `select revision, reviewer_user_id, reason from ngg_simulation.evaluation_reviews
          where evaluation_id = $1 order by revision`,
        [id],
      ),
    );
    expect(history.map((h) => [h.revision, h.reviewer_user_id])).toEqual([
      [1, creatorA],
      [2, adminA],
    ]);
    const audit = await db.query<{ action: string; metadata: { revision: number } }>(
      `select action, metadata from ngg_simulation.audit_events
        where target_id = $1 and action = 'evaluation.review' order by id`,
      [id],
    );
    expect(audit.map((a) => a.metadata.revision)).toEqual([1, 2]);

    // History cannot be rewritten: no privilege through the API, and a trigger for everyone else.
    expect(
      await sqlState(
        asApi(db, { user: adminA }, (tx) =>
          tx.query(
            `update ngg_simulation.evaluation_reviews set reason = 'x' where evaluation_id = $1`,
            [id],
          ),
        ),
      ),
    ).toBe(PERMISSION_DENIED);
    await db.exec('begin');
    expect(
      await sqlState(
        db.query(
          `update ngg_simulation.evaluation_reviews set reason = 'rewritten' where evaluation_id = $1`,
          [id],
        ),
      ),
    ).toBe('NG409');
    await db.exec('rollback');
  });

  it('shows participants the reviewed report but never reviewers, reasons or other sessions', async () => {
    const session = await newSession();
    await finish(db, session);
    const id = await store(db, creatorA, session.sessionId, 80);
    await review(db, creatorA, id, 0, { score: 55 });

    const seen = await asApi(db, participant(session), async (tx) => ({
      report: await tx.query<{ report: { overall: { score: number } } }>(
        `select report from ngg_simulation.evaluation_results where session_id = $1`,
        [session.sessionId],
      ),
      reviews: await tx.query(`select * from ngg_simulation.evaluation_reviews`),
    }));
    expect(one(seen.report).report.overall.score).toBe(55);
    expect(seen.reviews).toEqual([]);

    const viewerSees = await asApi(db, { user: viewerA }, (tx) =>
      tx.query(`select * from ngg_simulation.evaluation_reviews`),
    );
    expect(viewerSees).toEqual([]);
    const otherOrg = await asApi(db, { user: creatorB }, (tx) =>
      tx.query(`select * from ngg_simulation.evaluation_reviews`),
    );
    expect(otherOrg).toEqual([]);
  });

  it('removes quotations from reports and review copies once the transcript is deleted', async () => {
    const session = await newSession();
    await finish(db, session);
    const id = await store(db, creatorA, session.sessionId, 80);
    await review(db, creatorA, id, 0, { score: 70 });

    const run = () =>
      asApi(
        db,
        'none',
        async (tx) =>
          one(
            await tx.query<{ r: { redacted_reports: number; redacted_reviews: number } }>(
              'select ngg_simulation.redact_report_evidence() as r',
            ),
          ).r,
        { commit: true },
      );
    // Nothing is redacted while the transcript is still kept.
    expect((await run()).redacted_reports).toBe(0);

    await db.query(
      `update ngg_simulation.simulation_sessions set transcript_purged_at = now() where id = $1`,
      [session.sessionId],
    );
    const first = await run();
    expect(first.redacted_reports).toBeGreaterThanOrEqual(1);
    expect(first.redacted_reviews).toBeGreaterThanOrEqual(1);
    expect((await run()).redacted_reports).toBe(0);

    type Stored = {
      criteria: { excerpts: unknown[]; score: number }[];
      criticalMistakes: { excerpts: unknown[] }[];
      alternatives: unknown[];
      evidenceRemoved: boolean;
      overall: { score: number };
    };
    const row = one(
      await db.query<{ report: Stored; original_report: Stored; redacted: string | null }>(
        `select report, original_report, report_redacted_at as redacted
           from ngg_simulation.evaluation_results where id = $1`,
        [id],
      ),
    );
    for (const stored of [row.report, row.original_report]) {
      expect(stored.evidenceRemoved).toBe(true);
      expect(stored.alternatives).toEqual([]);
      expect(stored.criteria.every((c) => c.excerpts.length === 0)).toBe(true);
      expect(stored.criticalMistakes.every((m) => m.excerpts.length === 0)).toBe(true);
      expect(stored.criteria[0]?.score).toBe(4);
    }
    expect(row.report.overall.score).toBe(70);
    expect(row.redacted).not.toBeNull();
    const copy = one(
      await db.query<{ report: Stored }>(
        `select report from ngg_simulation.evaluation_reviews where evaluation_id = $1`,
        [id],
      ),
    );
    expect(copy.report.alternatives).toEqual([]);
    expect(JSON.stringify(copy.report)).not.toContain('זה האחרון');
  });

  it('redacts a Phase 7 report by its own format', async () => {
    const [row] = await db.query<{ r: Record<string, unknown> }>(
      `select ngg_simulation.redacted_report('{"mode":"scored","criteria":[{"criterionId":"a","evidence":"\\"quote\\"","evidenceRefs":[2]}],"criticalMistakes":[]}'::jsonb) as r`,
    );
    expect(row?.r).toEqual({
      mode: 'scored',
      criteria: [{ criterionId: 'a', evidence: '', evidenceRefs: [] }],
      criticalMistakes: [],
    });
  });

  it('is not reachable through the Supabase Data API roles', async () => {
    for (const call of [
      `select ngg_simulation.store_session_evaluation(gen_random_uuid(), '{}', null, null, '[]', null)`,
      `select ngg_simulation.review_session_evaluation(gen_random_uuid(), 0, '{}', null, null, '[]', '[]', 'reason')`,
      `select ngg_simulation.redact_report_evidence()`,
      `select * from ngg_simulation.evaluation_reviews`,
    ]) {
      for (const role of ['anon', 'authenticated', 'service_role'] as const) {
        expect(await sqlState(asSupabase(db, role, creatorA, (tx) => tx.query(call)))).toBe(
          PERMISSION_DENIED,
        );
      }
    }
  });
});
