import {
  RESULTS_PAGE_SIZE,
  ReviewChangeSchema,
  readEvaluationReport,
  upgradeDefinition,
} from '@ngg/shared';
import type {
  CompletionReason,
  EvaluationResponse,
  ReviewChange,
  SessionCompletion,
  SessionEvaluationDetail,
  SessionMessage,
  SessionOutcome,
  SessionResult,
  SimulationDefinition,
  SimulationResults,
} from '@ngg/shared';
import type { Database, SqlClient } from '../db/database';
import { detectInjectionSignals } from '../engines/guardrails';
import { AppError } from '../http/errors';
import { analyticsCriteria, workshopBudgetKey } from '../participant/repository';
import { requireAccess } from './repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const iso = (value: unknown) => new Date(value as string).toISOString();

interface SessionRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  simulation_id: string;
  version_id: string;
  version: number;
  link_label: string | null;
  participant_alias: string | null;
  status: 'active' | 'ended' | 'expired';
  started_at: string;
  ended_at: string | null;
  turn_count: number;
  completion_reason: CompletionReason | null;
  outcome: SessionOutcome | null;
  transcript_purged_at: string | null;
  workshop_id: string | null;
  workshop_budget: number | null;
  evaluation_id: string | null;
  report: unknown;
  review_revision: number | null;
  evaluator_version: string | null;
}

const SESSION_COLUMNS = `
  s.id, s.organization_id, v.simulation_id, s.version_id, v.version, l.label as link_label,
  s.participant_alias, s.status, s.started_at, s.ended_at, s.turn_count, s.completion_reason,
  s.outcome, s.transcript_purged_at, e.id as evaluation_id, e.report, e.review_revision,
  e.evaluator_version, s.workshop_id, w.request_budget as workshop_budget`;

const SESSION_FROM = `
  from ngg_simulation.simulation_sessions s
  join ngg_simulation.simulation_versions v on v.id = s.version_id
  left join ngg_simulation.participant_links l on l.id = s.link_id
  left join ngg_simulation.evaluation_results e on e.session_id = s.id
  left join ngg_simulation.workshops w on w.id = s.workshop_id`;

function completionOf(row: SessionRow): SessionCompletion | null {
  if (row.status === 'expired' && !row.completion_reason)
    return { reason: 'expired', outcome: null };
  if (row.completion_reason) return { reason: row.completion_reason, outcome: row.outcome };
  return row.status === 'ended' ? { reason: 'participant', outcome: null } : null;
}

function toResult(row: SessionRow, report: EvaluationResponse | null): SessionResult {
  return {
    sessionId: row.id,
    version: Number(row.version),
    linkLabel: row.link_label ?? '',
    participant: row.participant_alias,
    status: row.status,
    startedAt: iso(row.started_at),
    endedAt: row.ended_at ? iso(row.ended_at) : null,
    // turn_count is the number of participant messages (record_turn).
    learnerTurns: Number(row.turn_count),
    completion: completionOf(row),
    transcriptRemoved: row.transcript_purged_at !== null,
    evaluation: {
      status: report ? 'ready' : 'none',
      mode: report?.mode ?? null,
      overallStatus: report?.overall.status ?? null,
      score: report?.overall.score ?? null,
      passed: report?.overall.passed ?? null,
      reviewRevision: Number(row.review_revision ?? 0),
      evaluatorVersion: report?.evaluatorVersion ?? row.evaluator_version,
      simulated: report?.generation.simulated ?? false,
    },
  };
}

/** What a creator-run evaluation needs, read as the creator. */
export interface EvaluatorInput {
  sessionId: string;
  versionId: string;
  status: SessionRow['status'];
  definition: SimulationDefinition;
  transcript: SessionMessage[];
  completion: SessionCompletion | null;
  report: EvaluationResponse | null;
  /** The workshop's total request budget, charged for the evaluation (workshop sessions). */
  workshopBudget: { key: string; limit: number } | null;
}

/**
 * Results of published simulations and human review, for organisation administrators and
 * creators. Every query runs as the signed-in user under row level security; the explicit
 * role check returns "not found" for anyone else.
 */
export class ResultsRepository {
  constructor(private readonly db: Database) {}

  private as<T>(userId: string, fn: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.db.asUser(userId, async (sql, request) => {
      requireAccess(request);
      return fn(sql);
    });
  }

  private async canEdit(sql: SqlClient, organizationId: string): Promise<boolean> {
    const [row] = await sql.query<{ ok: boolean }>(
      `select ngg_simulation.has_org_role($1, array['org_admin', 'creator']) as ok`,
      [organizationId],
    );
    return row?.ok === true;
  }

  async list(userId: string, simulationId: string): Promise<SimulationResults> {
    if (!UUID.test(simulationId)) throw new AppError('not_found', 'Simulation not found');
    return this.as(userId, async (sql) => {
      const [simulation] = await sql.query<{ organization_id: string }>(
        'select organization_id from ngg_simulation.simulations where id = $1',
        [simulationId],
      );
      if (!simulation || !(await this.canEdit(sql, simulation.organization_id))) {
        throw new AppError('not_found', 'Simulation not found');
      }
      const rows = await sql.query<SessionRow>(
        `select ${SESSION_COLUMNS} ${SESSION_FROM}
          where v.simulation_id = $1
          order by s.started_at desc
          limit $2`,
        [simulationId, RESULTS_PAGE_SIZE + 1],
      );
      return {
        sessions: rows.slice(0, RESULTS_PAGE_SIZE).map((row) => toResult(row, this.report(row))),
        truncated: rows.length > RESULTS_PAGE_SIZE,
      };
    });
  }

  private report(
    row: SessionRow,
    definition?: SimulationDefinition,
    transcript: SessionMessage[] = [],
  ): EvaluationResponse | null {
    return readEvaluationReport(row.report, {
      criteria: definition?.evaluation.criteria ?? [],
      transcript,
    });
  }

  private async session(sql: SqlClient, sessionId: string) {
    if (!UUID.test(sessionId)) throw new AppError('not_found', 'Session not found');
    const [row] = await sql.query<SessionRow>(
      `select ${SESSION_COLUMNS} ${SESSION_FROM} where s.id = $1`,
      [sessionId],
    );
    if (!row || !(await this.canEdit(sql, row.organization_id))) {
      throw new AppError('not_found', 'Session not found');
    }
    const [projection] = await sql.query<{ evaluator: unknown; title: string; name: string }>(
      `select d.evaluator, v.title, coalesce(c.name, '') as name
         from ngg_simulation.version_definitions d
         join ngg_simulation.simulation_versions v on v.id = d.version_id
         left join ngg_simulation.character_configs c on c.version_id = d.version_id
        where d.version_id = $1`,
      [row.version_id],
    );
    const definition = upgradeDefinition(projection?.evaluator);
    if (!definition.ok) {
      console.error(
        JSON.stringify({ event: 'published_version_invalid', versionId: row.version_id }),
      );
      throw new AppError('internal_error', 'The simulation could not be loaded');
    }
    const messages = await sql.query<{
      turn_number: number;
      speaker: 'learner' | 'character';
      content: string;
    }>(
      `select turn_number, speaker, content from ngg_simulation.conversation_messages
        where session_id = $1 order by turn_number`,
      [sessionId],
    );
    const transcript: SessionMessage[] = messages.map((m) => ({
      n: Number(m.turn_number),
      role: m.speaker,
      content: m.content,
    }));
    return {
      row,
      definition: definition.definition,
      title: projection?.title ?? '',
      characterName: projection?.name || definition.definition.character.name,
      transcript,
    };
  }

  async detail(userId: string, sessionId: string): Promise<SessionEvaluationDetail> {
    return this.as(userId, async (sql) => {
      const { row, definition, title, characterName, transcript } = await this.session(
        sql,
        sessionId,
      );
      const context = { criteria: definition.evaluation.criteria, transcript };
      const report = readEvaluationReport(row.report, context);
      let originalReport: EvaluationResponse | null = null;
      let reviews: SessionEvaluationDetail['reviews'] = [];
      if (row.evaluation_id) {
        const [original] = await sql.query<{ original_report: unknown }>(
          'select original_report from ngg_simulation.evaluation_results where id = $1',
          [row.evaluation_id],
        );
        originalReport = readEvaluationReport(original?.original_report, context);
        const history = await sql.query<{
          revision: number;
          reviewer: string | null;
          reason: string;
          changes: unknown;
          created_at: string;
        }>(
          `select r.revision, p.display_name as reviewer, r.reason, r.changes, r.created_at
             from ngg_simulation.evaluation_reviews r
             left join ngg_simulation.profiles p on p.user_id = r.reviewer_user_id
            where r.evaluation_id = $1
            order by r.revision desc`,
          [row.evaluation_id],
        );
        reviews = history.map((entry) => ({
          revision: Number(entry.revision),
          reviewer: entry.reviewer,
          reason: entry.reason,
          changes: ReviewChangeSchema.array().catch([]).parse(entry.changes),
          createdAt: iso(entry.created_at),
        }));
      }
      const { evaluation } = definition;
      return {
        simulationId: row.simulation_id,
        simulationTitle: title,
        characterName,
        session: toResult(row, report),
        transcript,
        flaggedMessages: transcript
          .filter((m) => m.role === 'learner' && detectInjectionSignals(m.content).length > 0)
          .map((m) => m.n),
        report,
        originalReport,
        reviews,
        rubric: {
          mode: evaluation.mode,
          scale: evaluation.scale,
          passingScore: evaluation.mode === 'scored' ? evaluation.passingScore : null,
          criteria: evaluation.criteria.map((criterion) => ({
            id: criterion.id,
            label: criterion.label,
            description: criterion.description,
            weight: criterion.weight,
            anchors: criterion.anchors,
          })),
        },
        canReview: true,
      };
    });
  }

  /** Everything the evaluator needs for a creator-run evaluation of this session. */
  async evaluatorInput(userId: string, sessionId: string): Promise<EvaluatorInput> {
    return this.as(userId, async (sql) => {
      const { row, definition, transcript } = await this.session(sql, sessionId);
      return {
        sessionId: row.id,
        versionId: row.version_id,
        status: row.status,
        definition,
        transcript,
        completion: completionOf(row),
        report: readEvaluationReport(row.report, {
          criteria: definition.evaluation.criteria,
          transcript,
        }),
        workshopBudget:
          row.workshop_id && row.workshop_budget !== null
            ? { key: workshopBudgetKey(row.workshop_id), limit: Number(row.workshop_budget) }
            : null,
      };
    });
  }

  /** Stores a creator-run evaluation; returns the stored report (the first one wins). */
  async store(userId: string, sessionId: string, report: EvaluationResponse): Promise<void> {
    await this.as(userId, (sql) =>
      sql.query('select ngg_simulation.store_session_evaluation($1, $2, $3, $4, $5, $6)', [
        sessionId,
        JSON.stringify(report),
        report.overall.score,
        report.overall.passed,
        JSON.stringify(analyticsCriteria(report)),
        JSON.stringify(report.generation),
      ]),
    );
  }

  /** The effective report and its revision, for a review. */
  async current(
    userId: string,
    sessionId: string,
  ): Promise<{ evaluationId: string; revision: number; report: EvaluationResponse }> {
    return this.as(userId, async (sql) => {
      const { row, definition, transcript } = await this.session(sql, sessionId);
      const report = readEvaluationReport(row.report, {
        criteria: definition.evaluation.criteria,
        transcript,
      });
      if (!row.evaluation_id || !report) {
        throw new AppError('conflict', 'This session has no feedback to review');
      }
      return {
        evaluationId: row.evaluation_id,
        revision: Number(row.review_revision ?? 0),
        report,
      };
    });
  }

  async review(
    userId: string,
    evaluationId: string,
    baseRevision: number,
    report: EvaluationResponse,
    changes: readonly ReviewChange[],
    reason: string,
  ): Promise<number> {
    return this.as(userId, async (sql) => {
      const [row] = await sql.query<{ revision: number }>(
        `select ngg_simulation.review_session_evaluation($1, $2, $3, $4, $5, $6, $7, $8) as revision`,
        [
          evaluationId,
          baseRevision,
          JSON.stringify(report),
          report.overall.score,
          report.overall.passed,
          JSON.stringify(analyticsCriteria(report)),
          JSON.stringify(changes),
          reason,
        ],
      );
      return Number(row?.revision ?? baseRevision + 1);
    });
  }
}
