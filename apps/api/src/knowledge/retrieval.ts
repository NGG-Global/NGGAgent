import type { Database } from '../db/database';
import { AppError } from '../http/errors';

/**
 * Knowledge retrieval: the few passages relevant to the current turn or evaluation, never
 * whole documents. The interface is independent of the search technique, so a vector or
 * hybrid retriever can replace the PostgreSQL full-text one without touching the engines.
 */

export type KnowledgeAudience = 'character' | 'evaluator';

export interface RetrievalRequest {
  /** Knowledge bases assigned to this audience only (character or evaluator scope). */
  knowledgeBaseIds: readonly string[];
  query: string;
  audience: KnowledgeAudience;
  /** Data classes the AI request may carry (only fictional until NGG approves more). */
  dataClasses: readonly string[];
}

export interface RetrievedExcerpt {
  knowledgeBaseName: string;
  documentTitle: string;
  sourceId: string;
  versionId: string;
  versionNo: number;
  ordinal: number;
  heading: string | null;
  text: string;
  rank: number;
}

export interface KnowledgeRetriever {
  retrieve(request: RetrievalRequest): Promise<RetrievedExcerpt[]>;
}

/**
 * Strict context budgets (characters; Hebrew is roughly two characters per token). The
 * character gets a little background per turn; the evaluator a little more, once.
 */
export const RETRIEVAL_BUDGETS: Record<KnowledgeAudience, { chars: number; excerpts: number }> = {
  character: { chars: 1800, excerpts: 4 },
  evaluator: { chars: 3000, excerpts: 6 },
};

/** At most this many passages from one document, so one long file cannot crowd out the rest. */
const PER_DOCUMENT = 2;
/** Candidates fetched before selection. */
const CANDIDATES = 12;

/** Cuts text at the last sentence or word end, so the result (with "…") fits the limit. */
function trimTo(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit - 1);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  if (sentence > limit * 0.5) return cut.slice(0, sentence + 1);
  const space = cut.lastIndexOf(' ');
  return `${space > limit * 0.5 ? cut.slice(0, space) : cut}…`;
}

/**
 * Picks the excerpts to send: best ranked first, no more than two per document, and never
 * more than the audience's character budget. Pure, so it is tested without a database.
 */
export function selectExcerpts(
  candidates: readonly RetrievedExcerpt[],
  audience: KnowledgeAudience,
): RetrievedExcerpt[] {
  const budget = RETRIEVAL_BUDGETS[audience];
  const perSource = new Map<string, number>();
  const chosen: RetrievedExcerpt[] = [];
  let used = 0;
  for (const candidate of [...candidates].sort((a, b) => b.rank - a.rank)) {
    if (chosen.length >= budget.excerpts) break;
    const count = perSource.get(candidate.sourceId) ?? 0;
    if (count >= PER_DOCUMENT) continue;
    const remaining = budget.chars - used;
    if (remaining < 200) break;
    const text = trimTo(candidate.text, remaining);
    chosen.push({ ...candidate, text });
    perSource.set(candidate.sourceId, count + 1);
    used += text.length;
  }
  // Present passages of one document in their original order.
  return chosen.sort((a, b) =>
    a.sourceId === b.sourceId ? a.ordinal - b.ordinal : b.rank - a.rank,
  );
}

interface SearchRow extends Record<string, unknown> {
  knowledge_base_name: string;
  source_id: string;
  source_title: string;
  version_id: string;
  version_no: number;
  ordinal: number;
  heading: string | null;
  content: string;
  rank: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * PostgreSQL full-text search (ngg_simulation.search_knowledge, migration 7) as the
 * signed-in creator, so row level security limits it to the creator's organisations.
 */
export class PostgresKnowledgeRetriever implements KnowledgeRetriever {
  constructor(
    private readonly db: Database,
    private readonly userId: string,
  ) {}

  async retrieve(request: RetrievalRequest): Promise<RetrievedExcerpt[]> {
    const ids = [...new Set(request.knowledgeBaseIds.filter((id) => UUID.test(id)))];
    const query = request.query.trim().slice(0, 4000);
    if (ids.length === 0 || query === '') return [];
    const rows = await this.db.asUser(this.userId, async (sql, user) => {
      if (user.status !== 'ok') {
        throw new AppError(
          user.status === 'rate_limited' ? 'rate_limited' : 'no_app_access',
          'Knowledge is not available',
        );
      }
      return sql.query<SearchRow>(
        `select * from ngg_simulation.search_knowledge($1::uuid[], $2, $3::text[], $4)`,
        [ids, query, [...request.dataClasses], CANDIDATES],
      );
    });
    return selectExcerpts(
      rows.map((row) => ({
        knowledgeBaseName: row.knowledge_base_name,
        documentTitle: row.source_title,
        sourceId: row.source_id,
        versionId: row.version_id,
        versionNo: Number(row.version_no),
        ordinal: Number(row.ordinal),
        heading: row.heading,
        text: row.content,
        rank: Number(row.rank),
      })),
      request.audience,
    );
  }
}

/** The query for a character turn: the learner's message and the character's last line. */
export function characterQuery(message: string, lastCharacterLine: string | undefined): string {
  return [message, lastCharacterLine ?? ''].join(' ').slice(0, 1500);
}

/** The query for an evaluation: what the learner said, and the criteria being judged. */
export function evaluatorQuery(
  learnerLines: readonly string[],
  criteria: readonly string[],
): string {
  return [...criteria, ...learnerLines].join(' ').slice(0, 4000);
}
