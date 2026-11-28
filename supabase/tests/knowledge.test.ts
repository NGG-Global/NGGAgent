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
  sqlState,
  startSession,
  participant,
} from './harness';
import type { ApiTransaction, Sql, TestDatabase } from './harness';

/** Fictional reference passages (Hebrew and English). */
const PROCEDURE =
  'הזמנה דחופה מסומנת באדום במערכת ההזמנות ומטופלת בתוך שעתיים מרגע קבלתה. ראש הצוות אחראי לוודא שיש מחליף בכל משמרת.';
const BACKGROUND =
  'דנה עובדת בחברה תשע שנים. בחודש האחרון עבדה משמרות כפולות כי לא היה מחליף במחלקה.';
const RECIPE = 'מתכון לעוגת שוקולד: מערבבים קמח, סוכר, קקאו וביצים ואופים שלושים דקות.';
const ENGLISH = 'The department manager approves overtime orders in advance.';
const RUBRIC_SECRET = 'EVALUATOR-ONLY-CANARY: שאלה פתוחה אחת לפחות לפני הצעת פתרון.';

interface Seeded {
  knowledgeBaseId: string;
  sourceIds: string[];
}

/** A knowledge base with manual-text documents, each processed into one passage. */
async function seed(
  db: Sql,
  user: string,
  org: string,
  name: string,
  documents: { title: string; text: string; classification?: string }[],
): Promise<Seeded> {
  return asApi(
    db,
    { user },
    async (tx) => {
      const kb = one(
        await tx.query<{ id: string }>(
          `insert into ngg_simulation.knowledge_bases (organization_id, name) values ($1, $2) returning id`,
          [org, name],
        ),
      );
      const sourceIds: string[] = [];
      for (const doc of documents) {
        sourceIds.push(await addDocument(tx, org, kb.id, doc));
      }
      return { knowledgeBaseId: kb.id, sourceIds };
    },
    { commit: true },
  );
}

async function addDocument(
  tx: ApiTransaction,
  org: string,
  kb: string,
  doc: { title: string; text: string; classification?: string },
): Promise<string> {
  const source = one(
    await tx.query<{ id: string }>(
      `insert into ngg_simulation.knowledge_sources (organization_id, knowledge_base_id, title, kind, data_classification)
       values ($1, $2, $3, 'text', $4) returning id`,
      [org, kb, doc.title, doc.classification ?? 'fictional'],
    ),
  );
  const version = one(
    await tx.query<{ id: string; version_no: number; char_count: number }>(
      `insert into ngg_simulation.knowledge_versions
         (organization_id, source_id, origin, status, extraction_method, language, content)
       values ($1, $2, 'manual', 'awaiting_text', 'manual', 'he', $3)
       returning id, version_no, char_count`,
      [org, source.id, doc.text],
    ),
  );
  await tx.query(
    `insert into ngg_simulation.knowledge_chunks
       (organization_id, knowledge_base_id, source_id, version_id, ordinal, content, char_start, char_end)
     values ($1, $2, $3, $4, 0, $5, 0, $6)`,
    [org, kb, source.id, version.id, doc.text, doc.text.length],
  );
  await tx.query(`update ngg_simulation.knowledge_versions set status = 'ready' where id = $1`, [
    version.id,
  ]);
  await tx.query(
    `update ngg_simulation.knowledge_sources set current_version_id = $1 where id = $2`,
    [version.id, source.id],
  );
  return source.id;
}

function search(
  db: Sql,
  user: string,
  knowledgeBaseIds: string[],
  query: string,
  classes: string[] = ['fictional'],
) {
  return asApi(db, { user }, (tx) =>
    tx.query<{ source_title: string; content: string; rank: number; version_no: number }>(
      `select * from ngg_simulation.search_knowledge($1::uuid[], $2, $3::text[], 10)`,
      [knowledgeBaseIds, query, classes],
    ),
  );
}

describe('knowledge bases (migration 7)', () => {
  let db: TestDatabase;
  let orgA: string;
  let orgB: string;
  let creatorA: string;
  let adminA: string;
  let viewerA: string;
  let creatorB: string;
  let kbA: Seeded;
  let kbEvaluator: Seeded;
  let kbB: Seeded;

  beforeAll(async () => {
    db = await openProject();
    orgA = await createOrg(db, 'knowledge-a');
    orgB = await createOrg(db, 'knowledge-b');
    creatorA = await createMember(db, orgA, 'creator');
    adminA = await createMember(db, orgA, 'org_admin');
    viewerA = await createMember(db, orgA, 'viewer');
    creatorB = await createMember(db, orgB, 'creator');
    kbA = await seed(db, creatorA, orgA, 'אופק – נהלים', [
      { title: 'נוהל הזמנות דחופות', text: PROCEDURE },
      { title: 'רקע על דנה', text: BACKGROUND },
      { title: 'מתכון', text: RECIPE },
      { title: 'Overtime', text: ENGLISH },
      {
        title: 'פנימי',
        text: 'מסמך פנימי על הזמנות דחופות וסודות מסחריים',
        classification: 'internal',
      },
    ]);
    kbEvaluator = await seed(db, creatorA, orgA, 'מחוון למעריך', [
      { title: 'מחוון', text: RUBRIC_SECRET },
    ]);
    kbB = await seed(db, creatorB, orgB, 'ארגון אחר', [
      { title: 'נוהל של ארגון B', text: 'הזמנות דחופות בארגון B מטופלות בתוך יום.' },
    ]);
  });
  afterAll(() => db.close());

  describe('Hebrew-aware search', () => {
    it('matches singular and plural, prefixes and final letters', async () => {
      for (const query of ['הזמנות דחופות', 'בהזמנה הדחופה', 'מה עושים עם ההזמנות?']) {
        const rows = await search(db, creatorA, [kbA.knowledgeBaseId], query);
        expect(rows[0]?.source_title, query).toBe('נוהל הזמנות דחופות');
      }
    });

    it('ignores niqqud and geresh in the question', async () => {
      const rows = await search(db, creatorA, [kbA.knowledgeBaseId], 'הַזְמָנָה דְּחוּפָה');
      expect(rows[0]?.source_title).toBe('נוהל הזמנות דחופות');
    });

    it('finds English passages through stems', async () => {
      const rows = await search(db, creatorA, [kbA.knowledgeBaseId], 'Who approves the order?');
      expect(rows.map((row) => row.source_title)).toContain('Overtime');
    });

    it('returns nothing for unrelated questions and for questions made only of common words', async () => {
      expect(await search(db, creatorA, [kbA.knowledgeBaseId], 'מזג האוויר בטוקיו')).toEqual([]);
      expect(await search(db, creatorA, [kbA.knowledgeBaseId], 'מה זה של את על')).toEqual([]);
      const recipe = await search(db, creatorA, [kbA.knowledgeBaseId], 'מתי מחליף במשמרת?');
      expect(recipe.map((row) => row.source_title)).not.toContain('מתכון');
    });

    it('returns only the data classes asked for', async () => {
      const fictional = await search(db, creatorA, [kbA.knowledgeBaseId], 'סודות מסחריים');
      expect(fictional).toEqual([]);
      const internal = await search(db, creatorA, [kbA.knowledgeBaseId], 'סודות מסחריים', [
        'fictional',
        'internal',
      ]);
      expect(internal.map((row) => row.source_title)).toEqual(['פנימי']);
    });

    it('searches only the knowledge bases it is given', async () => {
      const rows = await search(db, creatorA, [kbA.knowledgeBaseId], 'שאלה פתוחה לפני פתרון');
      expect(rows.map((row) => row.content).join(' ')).not.toContain('EVALUATOR-ONLY-CANARY');
      const evaluator = await search(db, creatorA, [kbEvaluator.knowledgeBaseId], 'שאלה פתוחה');
      expect(evaluator[0]?.content).toContain('EVALUATOR-ONLY-CANARY');
    });
  });

  describe('tenant isolation and roles', () => {
    it('never returns another organisation’s passages, even when its ids are known', async () => {
      const rows = await search(
        db,
        creatorB,
        [kbA.knowledgeBaseId, kbB.knowledgeBaseId],
        'הזמנות דחופות',
      );
      expect(rows.map((row) => row.source_title)).toEqual(['נוהל של ארגון B']);
      const visible = await asApi(db, { user: creatorB }, (tx) =>
        tx.query(
          `select 1 from ngg_simulation.knowledge_chunks where knowledge_base_id = $1
           union all select 1 from ngg_simulation.knowledge_versions where organization_id = $2
           union all select 1 from ngg_simulation.knowledge_sources where organization_id = $2`,
          [kbA.knowledgeBaseId, orgA],
        ),
      );
      expect(visible).toEqual([]);
    });

    it('refuses writes into another organisation', async () => {
      const state = await sqlState(
        asApi(db, { user: creatorB }, (tx) =>
          tx.query(
            `insert into ngg_simulation.knowledge_sources (organization_id, knowledge_base_id, title, kind)
             values ($1, $2, 'injected', 'text')`,
            [orgA, kbA.knowledgeBaseId],
          ),
        ),
      );
      expect(state).toBe(PERMISSION_DENIED);
      // Pointing a passage of one's own organisation at another organisation's version fails too.
      const crossKey = await sqlState(
        asApi(db, { user: creatorB }, async (tx) => {
          const version = await tx.query<{ id: string }>(
            `select id from ngg_simulation.knowledge_versions limit 1`,
          );
          await tx.query(
            `insert into ngg_simulation.knowledge_chunks
               (organization_id, knowledge_base_id, source_id, version_id, ordinal, content, char_start, char_end)
             values ($1, $2, $3, $4, 9, 'x', 0, 1)`,
            [orgB, kbB.knowledgeBaseId, kbA.sourceIds[0], version[0]?.id ?? kbA.sourceIds[0]],
          );
        }),
      );
      expect(['23503', 'NG409', PERMISSION_DENIED]).toContain(crossKey);
    });

    it('keeps documents from viewers, participants and the Supabase Data API roles', async () => {
      const viewer = await asApi(db, { user: viewerA }, (tx) =>
        tx.query(
          `select 1 from ngg_simulation.knowledge_sources
           union all select 1 from ngg_simulation.knowledge_versions
           union all select 1 from ngg_simulation.knowledge_chunks`,
        ),
      );
      expect(viewer).toEqual([]);
      expect(await search(db, viewerA, [kbA.knowledgeBaseId], 'הזמנות דחופות')).toEqual([]);
      // Viewers still see knowledge base names (for the builder's assignment list).
      const names = await asApi(db, { user: viewerA }, (tx) =>
        tx.query(`select name from ngg_simulation.knowledge_bases where organization_id = $1`, [
          orgA,
        ]),
      );
      expect(names.length).toBeGreaterThan(0);

      const sim = await createPublishedSimulation(db, orgA, 'knowledge-sim');
      const link = await createLink(db, orgA, sim);
      const session = await startSession(db, link.hash);
      const asParticipant = await asApi(db, participant(session), (tx) =>
        tx.query(
          `select 1 from ngg_simulation.knowledge_sources
           union all select 1 from ngg_simulation.knowledge_chunks`,
        ),
      );
      expect(asParticipant).toEqual([]);
      for (const role of ['anon', 'authenticated'] as const) {
        expect(
          await sqlState(
            asSupabase(db, role, creatorA, (tx) =>
              tx.query('select * from ngg_simulation.knowledge_chunks'),
            ),
          ),
        ).toBe(PERMISSION_DENIED);
      }
    });
  });

  describe('rules enforced by the database', () => {
    it('numbers versions itself and keeps processed versions immutable', async () => {
      await asApi(db, { user: creatorA }, async (tx) => {
        const source = kbA.sourceIds[0];
        const v2 = one(
          await tx.query<{ version_no: number; char_count: number; id: string }>(
            `insert into ngg_simulation.knowledge_versions
               (organization_id, source_id, origin, status, extraction_method, content)
             values ($1, $2, 'correction', 'awaiting_text', 'manual', 'טקסט מתוקן')
             returning version_no, char_count, id`,
            [orgA, source],
          ),
        );
        expect(v2).toMatchObject({ version_no: 2, char_count: 'טקסט מתוקן'.length });
        const ready = one(
          await tx.query<{ id: string }>(
            `select current_version_id as id from ngg_simulation.knowledge_sources where id = $1`,
            [source],
          ),
        );
        expect(
          await sqlState(
            tx.query(
              `update ngg_simulation.knowledge_versions set content = 'changed' where id = $1`,
              [ready.id],
            ),
          ),
        ).toBe('NG409');
      });
      // Passages cannot be added to a processed version.
      const late = await sqlState(
        asApi(db, { user: creatorA }, async (tx) => {
          const current = one(
            await tx.query<{ id: string }>(
              `select current_version_id as id from ngg_simulation.knowledge_sources where id = $1`,
              [kbA.sourceIds[0]],
            ),
          );
          await tx.query(
            `insert into ngg_simulation.knowledge_chunks
               (organization_id, knowledge_base_id, source_id, version_id, ordinal, content, char_start, char_end)
             values ($1, $2, $3, $4, 5, 'late', 0, 4)`,
            [orgA, kbA.knowledgeBaseId, kbA.sourceIds[0], current.id],
          );
        }),
      );
      expect(late).toBe('NG409');
    });

    it('does not let the API set version numbers or text sizes', async () => {
      const state = await sqlState(
        asApi(db, { user: creatorA }, (tx) =>
          tx.query(
            `insert into ngg_simulation.knowledge_versions (organization_id, source_id, origin, version_no, char_count)
             values ($1, $2, 'manual', 99, 1)`,
            [orgA, kbA.sourceIds[0]],
          ),
        ),
      );
      expect(state).toBe(PERMISSION_DENIED);
    });

    it('accepts only a ready version as current', async () => {
      const state = await sqlState(
        asApi(db, { user: creatorA }, async (tx) => {
          const pending = one(
            await tx.query<{ id: string }>(
              `insert into ngg_simulation.knowledge_versions (organization_id, source_id, origin, status, content)
               values ($1, $2, 'manual', 'awaiting_text', 'x') returning id`,
              [orgA, kbA.sourceIds[1]],
            ),
          );
          await tx.query(
            `update ngg_simulation.knowledge_sources set current_version_id = $1 where id = $2`,
            [pending.id, kbA.sourceIds[1]],
          );
        }),
      );
      expect(state).toBe('NG409');
    });

    it('removes with a retention date, hides removed documents from search, and restores', async () => {
      await asApi(db, { user: creatorA }, async (tx) => {
        const removed = one(
          await tx.query<{ removed_at: string | null; days: number }>(
            `update ngg_simulation.knowledge_sources set status = 'removed' where id = $1
             returning removed_at, extract(day from purge_after - removed_at)::int as days`,
            [kbA.sourceIds[1]],
          ),
        );
        expect(removed.removed_at).not.toBeNull();
        expect(removed.days).toBe(30);
        const hidden = await tx.query(
          `select * from ngg_simulation.search_knowledge($1::uuid[], 'משמרות כפולות', array['fictional'], 10)`,
          [[kbA.knowledgeBaseId]],
        );
        expect(hidden).toEqual([]);
        const restored = one(
          await tx.query<{ removed_at: string | null; purge_after: string | null }>(
            `update ngg_simulation.knowledge_sources set status = 'active' where id = $1
             returning removed_at, purge_after`,
            [kbA.sourceIds[1]],
          ),
        );
        expect(restored).toEqual({ removed_at: null, purge_after: null });
      });
    });

    it('excludes archived knowledge bases from search and refuses new documents in them', async () => {
      await asApi(db, { user: adminA }, async (tx) => {
        await tx.query(
          `update ngg_simulation.knowledge_bases set status = 'archived' where id = $1`,
          [kbA.knowledgeBaseId],
        );
        const rows = await tx.query(
          `select * from ngg_simulation.search_knowledge($1::uuid[], 'הזמנות דחופות', array['fictional'], 10)`,
          [[kbA.knowledgeBaseId]],
        );
        expect(rows).toEqual([]);
        expect(
          await sqlState(
            tx.query(
              `insert into ngg_simulation.knowledge_sources (organization_id, knowledge_base_id, title, kind)
               values ($1, $2, 'late', 'text')`,
              [orgA, kbA.knowledgeBaseId],
            ),
          ),
        ).toBe('NG409');
      });
    });

    it('enforces the text quotas from app_limits', async () => {
      await db.exec(
        'update ngg_simulation.app_limits set max_knowledge_chars_per_version = 1000, max_knowledge_chars_per_org = 2000',
      );
      try {
        const tooLong = await sqlState(
          asApi(db, { user: creatorB }, (tx) =>
            tx.query(
              `insert into ngg_simulation.knowledge_versions (organization_id, source_id, origin, status, content)
               values ($1, $2, 'manual', 'awaiting_text', repeat('א', 1001))`,
              [orgB, kbB.sourceIds[0]],
            ),
          ),
        );
        expect(tooLong).toBe('NG413');
        const overQuota = await sqlState(
          asApi(db, { user: creatorB }, async (tx) => {
            for (let i = 0; i < 3; i += 1) {
              await tx.query(
                `insert into ngg_simulation.knowledge_versions (organization_id, source_id, origin, status, content)
                 values ($1, $2, 'manual', 'awaiting_text', repeat('א', 900))`,
                [orgB, kbB.sourceIds[0]],
              );
            }
          }),
        );
        expect(overQuota).toBe('NG507');
      } finally {
        await db.exec(
          'update ngg_simulation.app_limits set max_knowledge_chars_per_version = 150000, max_knowledge_chars_per_org = 3000000',
        );
      }
    });

    it('gives every uploaded file its own storage path and still refuses PowerPoint files', async () => {
      await asApi(db, { user: creatorB }, async (tx) => {
        const files = await tx.query<{ storage_path: string }>(
          `insert into ngg_simulation.knowledge_documents
             (organization_id, knowledge_base_id, display_name, file_name, mime_type, size_bytes)
           values ($1, $2, 'נוהל.pdf', 'original.pdf', 'application/pdf', 2000),
                  ($1, $2, 'נוהל.pdf', 'original.pdf', 'application/pdf', 2100)
           returning storage_path`,
          [orgB, kbB.knowledgeBaseId],
        );
        expect(new Set(files.map((file) => file.storage_path)).size).toBe(2);
      });
      const state = await sqlState(
        asApi(db, { user: creatorB }, (tx) =>
          tx.query(
            `insert into ngg_simulation.knowledge_documents
               (organization_id, knowledge_base_id, display_name, file_name, mime_type, size_bytes)
             values ($1, $2, 'מצגת.pptx', 'original.pptx',
                     'application/vnd.openxmlformats-officedocument.presentationml.presentation', 2000)`,
            [orgB, kbB.knowledgeBaseId],
          ),
        ),
      );
      expect(state).toBe('23514');
    });
  });
});
