import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PERMISSION_DENIED,
  asApi,
  asSupabase,
  createLink,
  createMember,
  createOrg,
  newToken,
  one,
  openProject,
  participant,
  sqlState,
  startSession,
} from './harness';
import type {
  ApiTransaction,
  PublishedSimulation,
  Sql,
  StartedSession,
  TestDatabase,
} from './harness';

/**
 * Migration 8: published version snapshots separated by audience, participant runtime
 * functions (projections, scoped knowledge search, idempotent turns, completion, restart,
 * reports) and their isolation.
 */

const HIDDEN = 'CHARACTER-ONLY-CANARY: הסיבה האמיתית היא מחלה במשפחה.';
const RUBRIC = 'EVALUATOR-ONLY-CANARY: שאלה פתוחה לפני פתרון.';
const BACKGROUND = 'דנה עובדת בחברה תשע שנים ועבדה משמרות כפולות בחודש האחרון.';
const STANDARD = 'נוהל משוב: לפתוח בשאלה פתוחה ולתת דוגמה מוגדרת מהשבוע האחרון.';

async function knowledgeBase(
  db: Sql,
  user: string,
  org: string,
  name: string,
  text: string,
): Promise<string> {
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
      await addText(tx, org, kb.id, text);
      return kb.id;
    },
    { commit: true },
  );
}

async function addText(tx: ApiTransaction, org: string, kb: string, text: string): Promise<void> {
  const source = one(
    await tx.query<{ id: string }>(
      `insert into ngg_simulation.knowledge_sources (organization_id, knowledge_base_id, title, kind)
       values ($1, $2, 'מסמך', 'text') returning id`,
      [org, kb],
    ),
  );
  const version = one(
    await tx.query<{ id: string }>(
      `insert into ngg_simulation.knowledge_versions (organization_id, source_id, origin, status, extraction_method, language, content)
       values ($1, $2, 'manual', 'awaiting_text', 'manual', 'he', $3) returning id`,
      [org, source.id, text],
    ),
  );
  await tx.query(
    `insert into ngg_simulation.knowledge_chunks
       (organization_id, knowledge_base_id, source_id, version_id, ordinal, content, char_start, char_end)
     values ($1, $2, $3, $4, 0, $5, 0, $6)`,
    [org, kb, source.id, version.id, text, text.length],
  );
  await tx.query(`update ngg_simulation.knowledge_versions set status = 'ready' where id = $1`, [
    version.id,
  ]);
  await tx.query(
    `update ngg_simulation.knowledge_sources set current_version_id = $1 where id = $2`,
    [version.id, source.id],
  );
}

/** Publishes a version as a creator, through the API role and row level security. */
async function publish(
  db: Sql,
  user: string,
  org: string,
  slug: string,
  knowledge: { character: string[]; evaluator: string[] },
  options: { maxTurns?: number; timeLimitMinutes?: number | null } = {},
): Promise<PublishedSimulation> {
  return asApi(
    db,
    { user },
    async (tx) => {
      const sim = one(
        await tx.query<{ id: string }>(
          `insert into ngg_simulation.simulations (organization_id, slug, reference, title, category)
           values ($1, $2, 'SIM-' || lpad((floor(random() * 900) + 100)::int::text, 3, '0'), 'שיחת משוב', 'managerial-feedback')
           returning id`,
          [org, slug],
        ),
      );
      const version = one(
        await tx.query<{ id: string }>(
          `insert into ngg_simulation.simulation_versions
             (organization_id, simulation_id, version, title, summary, estimated_minutes, max_turns, learner_brief)
           values ($1, $2, 1, 'שיחת משוב', 'תרחיש בדוי.', 10, $3, '{"learnerRole":"ראש צוות"}')
           returning id`,
          [org, sim.id, options.maxTurns ?? 8],
        ),
      );
      await tx.query(
        `insert into ngg_simulation.character_configs (version_id, organization_id, name, role_title, opening_line)
         values ($1, $2, 'דנה', 'רכזת', 'רצית לדבר איתי?')`,
        [version.id, org],
      );
      await tx.query(
        `insert into ngg_simulation.evaluation_rubrics (version_id, organization_id, criteria, passing_score)
         values ($1, $2, '[{"id":"listening","label":"הקשבה"}]', 70)`,
        [version.id, org],
      );
      const character = {
        scenario: { privateInfo: HIDDEN },
        dynamics: { completion: { timeLimitMinutes: options.timeLimitMinutes ?? null } },
        knowledge: { character: knowledge.character, evaluator: [] },
      };
      const evaluator = {
        advanced: { evaluatorInstructions: RUBRIC },
        knowledge: { character: [], evaluator: knowledge.evaluator },
      };
      await tx.query(
        `insert into ngg_simulation.version_definitions (version_id, organization_id, schema_version, character, evaluator)
         values ($1, $2, 2, $3, $4)`,
        [version.id, org, JSON.stringify(character), JSON.stringify(evaluator)],
      );
      for (const kb of [...knowledge.character, ...knowledge.evaluator]) {
        await tx.query(
          `insert into ngg_simulation.simulation_version_knowledge (version_id, knowledge_base_id, organization_id)
           values ($1, $2, $3)`,
          [version.id, kb, org],
        );
      }
      await tx.query(
        `update ngg_simulation.simulation_versions set status = 'published' where id = $1`,
        [version.id],
      );
      await tx.query(`update ngg_simulation.simulations set status = 'published' where id = $1`, [
        sim.id,
      ]);
      return { simulationId: sim.id, versionId: version.id };
    },
    { commit: true },
  );
}

const asParticipant = <T>(
  db: Sql,
  session: StartedSession,
  fn: (tx: ApiTransaction) => Promise<T>,
) => asApi(db, participant(session), fn);

const turn = (
  tx: Sql,
  key: string,
  options: { reason?: string | null; outcome?: string | null; state?: unknown } = {},
) =>
  tx.query<{
    learner_turn: number;
    character_turn: number;
    learner_turns_used: number;
    replayed: boolean;
    session_status: string;
  }>(
    `select * from ngg_simulation.record_turn($1, 'שלום', 'שלום לך', '{"provider":"mock","model":"m","simulated":true}', $2, $3, $4)`,
    [
      key,
      JSON.stringify(
        options.state ?? { variables: { trust: 45 }, disclosed: [], memory: [], memoryDropped: 0 },
      ),
      options.reason ?? null,
      options.outcome ?? null,
    ],
  );

describe('role-play runtime (migration 8)', () => {
  let db: TestDatabase;
  let orgA: string;
  let orgB: string;
  let creatorA: string;
  let viewerA: string;
  let creatorB: string;
  let characterKb: string;
  let evaluatorKb: string;
  let otherOrgKb: string;
  let sim: PublishedSimulation;

  beforeAll(async () => {
    db = await openProject();
    orgA = await createOrg(db, 'roleplay-a');
    orgB = await createOrg(db, 'roleplay-b');
    creatorA = await createMember(db, orgA, 'creator');
    viewerA = await createMember(db, orgA, 'viewer');
    creatorB = await createMember(db, orgB, 'creator');
    characterKb = await knowledgeBase(db, creatorA, orgA, 'רקע הדמות', BACKGROUND);
    evaluatorKb = await knowledgeBase(db, creatorA, orgA, 'נהלים למעריך', STANDARD);
    otherOrgKb = await knowledgeBase(db, creatorB, orgB, 'ארגון אחר', BACKGROUND);
    sim = await publish(
      db,
      creatorA,
      orgA,
      'roleplay-main',
      {
        character: [characterKb],
        evaluator: [evaluatorKb],
      },
      { timeLimitMinutes: 15 },
    );
  });

  afterAll(async () => {
    await db.close();
  });

  it('keeps a published snapshot immutable and hidden from viewers', async () => {
    const state = await sqlState(
      asApi(db, { user: creatorA }, (tx) =>
        tx.query(
          `update ngg_simulation.version_definitions set character = '{}' where version_id = $1`,
          [sim.versionId],
        ),
      ),
    );
    // No UPDATE privilege at all; the immutability trigger also guards any other path.
    expect(state).toBe(PERMISSION_DENIED);
    const viewer = await asApi(db, { user: viewerA }, (tx) =>
      tx.query(`select * from ngg_simulation.version_definitions`),
    );
    expect(viewer).toEqual([]);
    const otherOrg = await asApi(db, { user: creatorB }, (tx) =>
      tx.query(`select * from ngg_simulation.version_definitions`),
    );
    expect(otherOrg).toEqual([]);
  });

  it('previews a link with its ids and time limit, and reports revoked links', async () => {
    const link = await createLink(db, orgA, sim);
    const [row] = await asApi(db, 'none', (tx) =>
      tx.query<{ status: string; link_id: string; version_id: string; time_limit_minutes: number }>(
        `select * from ngg_simulation.link_preview(decode($1, 'hex'))`,
        [link.hash],
      ),
    );
    expect(row).toMatchObject({
      status: 'ok',
      link_id: link.linkId,
      version_id: sim.versionId,
      time_limit_minutes: 15,
    });
    await db.query(`update ngg_simulation.participant_links set revoked_at = now() where id = $1`, [
      link.linkId,
    ]);
    const [revoked] = await asApi(db, 'none', (tx) =>
      tx.query<{ status: string }>(
        `select status from ngg_simulation.link_preview(decode($1, 'hex'))`,
        [link.hash],
      ),
    );
    expect(revoked?.status).toBe('revoked');
  });

  it('gives each engine only its own projection', async () => {
    const session = await startSession(db, (await createLink(db, orgA, sim)).hash);
    const { character, evaluator, direct } = await asParticipant(db, session, async (tx) => ({
      character: one(
        await tx.query<{ d: unknown }>(
          'select ngg_simulation.participant_character_definition() as d',
        ),
      ).d,
      evaluator: one(
        await tx.query<{ d: unknown }>(
          'select ngg_simulation.participant_evaluator_definition() as d',
        ),
      ).d,
      direct: await tx.query('select * from ngg_simulation.version_definitions'),
    }));
    expect(JSON.stringify(character)).toContain('CHARACTER-ONLY-CANARY');
    expect(JSON.stringify(character)).not.toContain('EVALUATOR-ONLY-CANARY');
    expect(JSON.stringify(evaluator)).toContain('EVALUATOR-ONLY-CANARY');
    expect(JSON.stringify(evaluator)).not.toContain('CHARACTER-ONLY-CANARY');
    expect(direct).toEqual([]);
    expect(
      await sqlState(
        asApi(db, 'none', (tx) =>
          tx.query('select ngg_simulation.participant_character_definition()'),
        ),
      ),
    ).toBe('NG401');
  });

  it('searches knowledge for the session version and one audience only', async () => {
    const session = await startSession(db, (await createLink(db, orgA, sim)).hash);
    const search = (audience: string, query: string) =>
      asParticipant(db, session, (tx) =>
        tx.query<{ content: string; knowledge_base_id: string }>(
          `select * from ngg_simulation.participant_search_knowledge($1, $2, 5)`,
          [audience, query],
        ),
      );
    const character = await search('character', 'משמרות כפולות');
    expect(character.map((r) => r.knowledge_base_id)).toEqual([characterKb]);
    expect(await search('character', 'נוהל משוב שאלה פתוחה')).toEqual([]);
    const evaluator = await search('evaluator', 'נוהל משוב שאלה פתוחה');
    expect(evaluator.map((r) => r.knowledge_base_id)).toEqual([evaluatorKb]);
    expect(await search('evaluator', 'משמרות כפולות')).toEqual([]);
    // Another organisation's knowledge base with the same text is never reached.
    expect(character.map((r) => r.knowledge_base_id)).not.toContain(otherOrgKb);
    expect(await sqlState(search('everyone', 'משמרות'))).toBe('NG422');
  });

  it('records a turn with its state once, and replays a repeated request key', async () => {
    const session = await startSession(db, (await createLink(db, orgA, sim)).hash);
    const first = await asApi(db, participant(session), (tx) => turn(tx, 'request-0001'), {
      commit: true,
    });
    expect(one(first)).toMatchObject({
      learner_turn: 2,
      character_turn: 3,
      replayed: false,
      session_status: 'active',
    });
    const again = await asApi(db, participant(session), (tx) => turn(tx, 'request-0001'), {
      commit: true,
    });
    expect(one(again)).toMatchObject({ learner_turn: 2, character_turn: 3, replayed: true });
    const stored = await db.query<{ n: string; state: unknown }>(
      `select (select count(*) from ngg_simulation.conversation_messages where session_id = $1) as n,
              (select engine_state from ngg_simulation.simulation_sessions where id = $1) as state`,
      [session.sessionId],
    );
    expect(Number(one(stored).n)).toBe(3);
    expect(one(stored).state).toMatchObject({ variables: { trust: 45 } });

    expect(await sqlState(asParticipant(db, session, (tx) => turn(tx, 'bad key!')))).toBe('NG422');
    expect(
      await sqlState(
        asParticipant(db, session, (tx) => turn(tx, 'request-0002', { outcome: 'agreement' })),
      ),
    ).toBe('NG422');
    expect(
      await sqlState(
        asParticipant(db, session, (tx) => turn(tx, 'request-0002', { reason: 'participant' })),
      ),
    ).toBe('NG422');
  });

  it('ends the session when a turn completes it, and refuses further turns', async () => {
    const session = await startSession(db, (await createLink(db, orgA, sim)).hash);
    const done = await asApi(
      db,
      participant(session),
      (tx) => turn(tx, 'request-0101', { reason: 'character', outcome: 'agreement' }),
      { commit: true },
    );
    expect(one(done).session_status).toBe('ended');
    const row = one(
      await db.query<{ status: string; completion_reason: string; outcome: string }>(
        `select status, completion_reason, outcome from ngg_simulation.simulation_sessions where id = $1`,
        [session.sessionId],
      ),
    );
    expect(row).toEqual({ status: 'ended', completion_reason: 'character', outcome: 'agreement' });
    expect(await sqlState(asParticipant(db, session, (tx) => turn(tx, 'request-0102')))).toBe(
      'NG410',
    );
    // The stored exchange can still be replayed after the session ended.
    const replay = await asParticipant(db, session, (tx) => turn(tx, 'request-0101'));
    expect(one(replay).replayed).toBe(true);
  });

  it('lets the participant finish, once', async () => {
    const session = await startSession(db, (await createLink(db, orgA, sim)).hash);
    const finish = (tx: Sql) =>
      tx.query<{ s: string }>(`select ngg_simulation.finish_session('participant') as s`);
    expect(one(await asApi(db, participant(session), finish, { commit: true })).s).toBe('ended');
    expect(one(await asApi(db, participant(session), finish, { commit: true })).s).toBe('ended');
    const row = one(
      await db.query<{ completion_reason: string }>(
        `select completion_reason from ngg_simulation.simulation_sessions where id = $1`,
        [session.sessionId],
      ),
    );
    expect(row.completion_reason).toBe('participant');
    expect(
      await sqlState(
        asParticipant(db, session, (tx) =>
          tx.query(`select ngg_simulation.finish_session('threshold')`),
        ),
      ),
    ).toBe('NG422');
  });

  it('restarts without using a link slot, up to the limit', async () => {
    const link = await createLink(db, orgA, sim, { maxSessions: 1 });
    let session = await startSession(db, link.hash);
    const restart = async (current: StartedSession) => {
      const token = newToken();
      const row = one(
        await asApi(
          db,
          participant(current),
          (tx) =>
            tx.query<{ status: string; session_id: string }>(
              `select * from ngg_simulation.restart_session(decode($1, 'hex'))`,
              [token.hash],
            ),
          { commit: true },
        ),
      );
      return { status: row.status, sessionId: row.session_id, tokenHash: token.hash };
    };
    const second = await restart(session);
    expect(second.status).toBe('ok');
    const rows = await db.query<{
      id: string;
      status: string;
      completion_reason: string | null;
      restart_count: number;
    }>(
      `select id, status, completion_reason, restart_count from ngg_simulation.simulation_sessions
       where link_id = $1 order by started_at, restart_count`,
      [link.linkId],
    );
    expect(rows.map((r) => [r.status, r.completion_reason, r.restart_count])).toEqual([
      ['ended', 'restarted', 0],
      ['active', null, 1],
    ]);
    const used = one(
      await db.query<{ sessions_started: number }>(
        `select sessions_started from ngg_simulation.participant_links where id = $1`,
        [link.linkId],
      ),
    );
    expect(used.sessions_started).toBe(1);
    const opening = await db.query(
      `select 1 from ngg_simulation.conversation_messages where session_id = $1 and turn_number = 1 and speaker = 'character'`,
      [second.sessionId],
    );
    expect(opening).toHaveLength(1);
    // The new token works; the limit (two restarts by default) stops the third one.
    session = second;
    const third = await restart(session);
    expect(third.status).toBe('ok');
    expect((await restart(third)).status).toBe('restart_limit');
  });

  it('stores one report per session, also without a score', async () => {
    const session = await startSession(db, (await createLink(db, orgA, sim)).hash);
    const record = (tx: Sql) =>
      tx.query<{ id: string }>(
        `select ngg_simulation.record_session_report('{"mode":"qualitative"}', null, null, '[]', '{"provider":"mock","model":"m","simulated":true}') as id`,
      );
    const first = one(await asApi(db, participant(session), record, { commit: true }));
    const second = one(await asApi(db, participant(session), record, { commit: true }));
    expect(second.id).toBe(first.id);
    const row = one(
      await db.query<{
        overall_score: string | null;
        passed: boolean | null;
        report: unknown;
        status: string;
      }>(
        `select r.overall_score, r.passed, r.report, s.status from ngg_simulation.evaluation_results r
         join ngg_simulation.simulation_sessions s on s.id = r.session_id where r.session_id = $1`,
        [session.sessionId],
      ),
    );
    expect(row).toEqual({
      overall_score: null,
      passed: null,
      report: { mode: 'qualitative' },
      status: 'ended',
    });
  });

  it('is not reachable through the Supabase Data API roles', async () => {
    for (const role of ['anon', 'authenticated'] as const) {
      expect(
        await sqlState(
          asSupabase(db, role, null, (tx) =>
            tx.query(`select * from ngg_simulation.link_preview('\\x00')`),
          ),
        ),
      ).toBe(PERMISSION_DENIED);
    }
  });
});
