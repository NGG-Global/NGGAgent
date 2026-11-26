import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EVALUATOR_INSTRUCTIONS,
  HIDDEN_MOTIVATION,
  PERMISSION_DENIED,
  SYSTEM_PROMPT,
  asApi,
  createLink,
  createMember,
  createOrg,
  createPublishedSimulation,
  newToken,
  openProject,
  one,
  participant,
  sqlState,
  startSession,
} from './harness';
import type { PublishedSimulation, StartedSession, TestDatabase } from './harness';

describe('anonymous participants', () => {
  let db: TestDatabase;
  let org: string;
  let sim: PublishedSimulation;
  let link: { linkId: string; hash: string };
  let mine: StartedSession;
  let theirs: StartedSession;

  beforeAll(async () => {
    db = await openProject();
    org = await createOrg(db, 'client-a');
    await createMember(db, org, 'creator');
    sim = await createPublishedSimulation(db, org, 'talk', { maxTurns: 2 });
    link = await createLink(db, org, sim);
    mine = await startSession(db, link.hash);
    theirs = await startSession(db, link.hash);
  });
  afterAll(() => db.close());

  it('sees nothing without an actor except the limits', async () => {
    for (const table of [
      'simulations',
      'simulation_versions',
      'simulation_sessions',
      'conversation_messages',
      'profiles',
      'organizations',
    ]) {
      const rows = await asApi(db, 'none', (tx) =>
        tx.query(`select 1 from ngg_simulation.${table}`),
      );
      expect(rows, table).toEqual([]);
    }
    const limits = await asApi(db, 'none', (tx) =>
      tx.query('select max_turns_per_session from ngg_simulation.app_limits'),
    );
    expect(limits).toHaveLength(1);
  });

  it('previews a valid link with the learner brief only', async () => {
    const [preview] = await asApi(db, 'none', (tx) =>
      tx.query<Record<string, unknown>>(
        `select * from ngg_simulation.preview_link(decode($1, 'hex'))`,
        [link.hash],
      ),
    );
    expect(preview?.status).toBe('ok');
    const serialised = JSON.stringify(preview);
    for (const secret of [
      HIDDEN_MOTIVATION,
      SYSTEM_PROMPT,
      EVALUATOR_INSTRUCTIONS,
      'Hidden rubric text',
    ]) {
      expect(serialised).not.toContain(secret);
    }
    const [unknown] = await asApi(db, 'none', (tx) =>
      tx.query<{ status: string }>(
        `select status from ngg_simulation.preview_link(decode($1, 'hex'))`,
        [newToken().hash],
      ),
    );
    expect(unknown?.status).toBe('not_found');
  });

  it('starts a session whose first utterance is the opening line', async () => {
    expect(mine.status).toBe('ok');
    const rows = await asApi(db, participant(mine), (tx) =>
      tx.query<{ turn_number: number; speaker: string }>(
        'select turn_number, speaker from ngg_simulation.conversation_messages order by turn_number',
      ),
    );
    expect(rows).toEqual([{ turn_number: 1, speaker: 'character' }]);
  });

  it("reads only its own session, never another participant's", async () => {
    const sessions = await asApi(db, participant(mine), (tx) =>
      tx.query<{ id: string }>('select id from ngg_simulation.simulation_sessions'),
    );
    expect(sessions.map((row) => row.id)).toEqual([mine.sessionId]);
    const messages = await asApi(db, participant(mine), (tx) =>
      tx.query('select 1 from ngg_simulation.conversation_messages where session_id = $1', [
        theirs.sessionId,
      ]),
    );
    expect(messages).toEqual([]);
  });

  it('is rejected with a wrong or borrowed token', async () => {
    const forged = await asApi(
      db,
      { participant: { sessionId: theirs.sessionId, tokenHash: mine.tokenHash } },
      async (tx) => ({
        begin: tx.begin,
        rows: await tx.query('select 1 from ngg_simulation.simulation_sessions'),
      }),
    );
    expect(forged.begin?.status).toBe('invalid');
    expect(forged.rows).toEqual([]);
  });

  it('reads the published learner brief of its own version and nothing else of the authoring model', async () => {
    const versions = await asApi(db, participant(mine), (tx) =>
      tx.query<{ id: string }>('select id from ngg_simulation.simulation_versions'),
    );
    expect(versions.map((row) => row.id)).toEqual([sim.versionId]);
    for (const table of [
      'simulations',
      'character_configs',
      'behavioral_rules',
      'evaluation_rubrics',
      'knowledge_documents',
      'workshops',
      'organizations',
      'audit_events',
      'usage_events',
    ]) {
      const rows = await asApi(db, participant(mine), (tx) =>
        tx.query(`select 1 from ngg_simulation.${table}`),
      );
      expect(rows, table).toEqual([]);
    }
    const links = await asApi(db, participant(mine), (tx) =>
      tx.query('select id from ngg_simulation.participant_links'),
    );
    expect(links).toEqual([]);
  });

  it('cannot write directly to sessions or transcripts', async () => {
    for (const statement of [
      `insert into ngg_simulation.conversation_messages (session_id, organization_id, turn_number, speaker, content) values ('${mine.sessionId}', '${org}', 9, 'character', 'fake')`,
      `update ngg_simulation.simulation_sessions set turn_count = 0`,
    ]) {
      expect(
        await sqlState(asApi(db, participant(mine), (tx) => tx.query(statement))),
        statement,
      ).toBe(PERMISSION_DENIED);
    }
    // The API role may update links for creators; for a participant no row qualifies.
    const changed = await asApi(db, participant(mine), (tx) =>
      tx.query('update ngg_simulation.participant_links set max_sessions = 500 returning id'),
    );
    expect(changed).toEqual([]);
  });

  it('records exchanges through the runtime function and enforces the turn limit', async () => {
    const first = await asApi(
      db,
      participant(mine),
      (tx) =>
        tx.query<Record<string, number>>(
          `select * from ngg_simulation.record_exchange('Hi Dana', 'Hello', '{"provider":"mock","model":"m","simulated":true}')`,
        ),
      { commit: true },
    );
    expect(first[0]).toMatchObject({
      learner_turn: 2,
      character_turn: 3,
      learner_turns_used: 1,
      learner_turns_allowed: 2,
    });
    await asApi(
      db,
      participant(mine),
      (tx) => tx.query(`select * from ngg_simulation.record_exchange('Second', 'Reply', null)`),
      { commit: true },
    );
    expect(
      await sqlState(
        asApi(db, participant(mine), (tx) =>
          tx.query(`select * from ngg_simulation.record_exchange('Third', 'Reply', null)`),
        ),
      ),
    ).toBe('NG409');
  });

  it('rejects messages over the configured length', async () => {
    expect(
      await sqlState(
        asApi(db, participant(theirs), (tx) =>
          tx.query(`select * from ngg_simulation.record_exchange(repeat('x', 1001), 'ok', null)`),
        ),
      ),
    ).toBe('NG413');
  });
});

describe('hidden prompt access', () => {
  let db: TestDatabase;
  let session: StartedSession;
  let creator: string;
  let viewer: string;
  let otherCreator: string;

  beforeAll(async () => {
    db = await openProject();
    const org = await createOrg(db, 'client-a');
    const otherOrg = await createOrg(db, 'client-b');
    creator = await createMember(db, org, 'creator');
    viewer = await createMember(db, org, 'viewer');
    otherCreator = await createMember(db, otherOrg, 'creator');
    const sim = await createPublishedSimulation(db, org, 'talk');
    const link = await createLink(db, org, sim);
    session = await startSession(db, link.hash);
  });
  afterAll(() => db.close());

  it('gives the role-play call the hidden persona and rules, and no rubric', async () => {
    const [row] = await asApi(db, participant(session), (tx) =>
      tx.query<{ context: Record<string, unknown> }>(
        'select ngg_simulation.participant_roleplay_context() as context',
      ),
    );
    const text = JSON.stringify(row?.context);
    expect(text).toContain(HIDDEN_MOTIVATION);
    expect(text).toContain(SYSTEM_PROMPT);
    expect(text).not.toContain(EVALUATOR_INSTRUCTIONS);
    expect(text).not.toContain('Hidden rubric text');
  });

  it('gives the evaluation call the rubric, and no hidden persona or system prompt', async () => {
    const [row] = await asApi(db, participant(session), (tx) =>
      tx.query<{ context: Record<string, unknown> }>(
        'select ngg_simulation.participant_evaluation_context() as context',
      ),
    );
    const text = JSON.stringify(row?.context);
    expect(text).toContain(EVALUATOR_INSTRUCTIONS);
    expect(text).not.toContain(HIDDEN_MOTIVATION);
    expect(text).not.toContain(SYSTEM_PROMPT);
  });

  it('refuses both contexts without a valid participant session', async () => {
    for (const actor of [
      'none',
      { user: creator },
      { user: viewer },
      { user: otherCreator },
    ] as const) {
      for (const fn of ['participant_roleplay_context', 'participant_evaluation_context']) {
        expect(
          await sqlState(asApi(db, actor, (tx) => tx.query(`select ngg_simulation.${fn}()`))),
          `${fn}`,
        ).toBe('NG401');
      }
    }
  });

  it('never returns hidden fields through tables to participants, viewers or other organisations', async () => {
    for (const actor of [participant(session), { user: viewer }, { user: otherCreator }]) {
      const rows = await asApi(db, actor, (tx) =>
        tx.query(`select system_prompt, hidden_persona from ngg_simulation.character_configs
                  union all select evaluator_instructions, criteria from ngg_simulation.evaluation_rubrics`),
      );
      expect(rows).toEqual([]);
    }
  });
});

describe('participant limits', () => {
  let db: TestDatabase;
  let org: string;
  let sim: PublishedSimulation;

  beforeAll(async () => {
    db = await openProject();
    org = await createOrg(db, 'client-a');
    sim = await createPublishedSimulation(db, org, 'talk');
  });
  afterAll(() => db.close());

  it('refuses revoked, expired and used-up links', async () => {
    const revoked = await createLink(db, org, sim);
    await db.query(`update ngg_simulation.participant_links set revoked_at = now() where id = $1`, [
      revoked.linkId,
    ]);
    expect((await startSession(db, revoked.hash)).status).toBe('revoked');

    const expired = await createLink(db, org, sim);
    await db.query(
      `update ngg_simulation.participant_links set expires_at = created_at + interval '1 second' where id = $1`,
      [expired.linkId],
    );
    await db.query(
      `update ngg_simulation.participant_links set created_at = now() - interval '1 hour', expires_at = now() - interval '59 minutes' where id = $1`,
      [expired.linkId],
    );
    expect((await startSession(db, expired.hash)).status).toBe('expired');

    const single = await createLink(db, org, sim, { maxSessions: 1 });
    expect((await startSession(db, single.hash)).status).toBe('ok');
    expect((await startSession(db, single.hash)).status).toBe('exhausted');
  });

  it('stops at the concurrent session limit', async () => {
    await db.exec(
      `update ngg_simulation.app_limits set max_concurrent_sessions = 3, max_concurrent_sessions_per_org = 3`,
    );
    const link = await createLink(db, org, sim);
    const statuses: string[] = [];
    for (let i = 0; i < 4; i += 1) statuses.push((await startSession(db, link.hash)).status);
    // One session is already active from the previous test.
    expect(statuses).toEqual(['ok', 'ok', 'capacity', 'capacity']);
    await db.exec(
      `update ngg_simulation.app_limits set max_concurrent_sessions = 8, max_concurrent_sessions_per_org = 8`,
    );
  });

  it('rate-limits participant requests per session', async () => {
    await db.exec(`update ngg_simulation.app_limits set requests_per_minute_per_session = 2`);
    const link = await createLink(db, org, sim);
    const session = await startSession(db, link.hash);
    const statuses: unknown[] = [];
    for (let i = 0; i < 3; i += 1) {
      statuses.push(
        await asApi(db, participant(session), async (tx) => tx.begin?.status, { commit: true }),
      );
    }
    expect(statuses).toEqual(['ok', 'ok', 'rate_limited']);
    await db.exec(`update ngg_simulation.app_limits set requests_per_minute_per_session = 30`);
  });

  it('enforces document count and storage quotas when files are registered', async () => {
    const creator = await createMember(db, org, 'creator');
    await db.exec(
      `update ngg_simulation.app_limits set max_documents_per_org = 2, max_storage_bytes_per_org = 3000`,
    );
    const kb = one(
      await asApi(
        db,
        { user: creator },
        (tx) =>
          tx.query<{ id: string }>(
            `insert into ngg_simulation.knowledge_bases (organization_id, name) values ($1, 'KB') returning id`,
            [org],
          ),
        { commit: true },
      ),
    );
    const register = (size: number) =>
      asApi(
        db,
        { user: creator },
        (tx) =>
          tx.query(
            `insert into ngg_simulation.knowledge_documents (organization_id, knowledge_base_id, display_name, file_name, mime_type, size_bytes)
           values ($1, $2, 'Doc', 'doc.pdf', 'application/pdf', $3) returning storage_path`,
            [org, kb.id, size],
          ),
        { commit: true },
      );
    const [first] = await register(1000);
    expect(String((first as { storage_path: string }).storage_path)).toMatch(
      new RegExp(`^${org}/${kb.id}/[0-9a-f-]{36}/doc\\.pdf$`),
    );
    expect(await sqlState(register(2500))).toBe('NG507');
    await register(1000);
    expect(await sqlState(register(10))).toBe('NG507');
  });
});

describe('retention', () => {
  let db: TestDatabase;
  let ended: StartedSession;

  beforeAll(async () => {
    db = await openProject();
    const org = await createOrg(db, 'client-a');
    const sim = await createPublishedSimulation(db, org, 'talk');
    const link = await createLink(db, org, sim);
    ended = await startSession(db, link.hash);
    await asApi(
      db,
      participant(ended),
      async (tx) => {
        await tx.query(
          `select * from ngg_simulation.record_exchange('A learner sentence', 'Reply', null)`,
        );
        await tx.query(
          `select ngg_simulation.record_evaluation(80, true,
           '[{"id":"listening","score":80,"evidence":"A learner sentence","evidenceRefs":[2]}]', null)`,
        );
      },
      { commit: true },
    );
  });
  afterAll(() => db.close());

  it('removes transcripts and evidence quotes after the retention period, keeping scores', async () => {
    await db.query(
      `update ngg_simulation.simulation_sessions set ended_at = now() - interval '400 days' where id = $1`,
      [ended.sessionId],
    );
    const [result] = await asApi(
      db,
      'none',
      (tx) =>
        tx.query<{ r: Record<string, number> }>('select ngg_simulation.apply_retention() as r'),
      { commit: true },
    );
    expect(result?.r).toMatchObject({ transcripts_purged: 1, messages_deleted: 3 });
    const messages = await db.query(
      'select 1 from ngg_simulation.conversation_messages where session_id = $1',
      [ended.sessionId],
    );
    expect(messages).toEqual([]);
    const [evaluation] = await db.query<{ overall_score: string; criteria: unknown }>(
      'select overall_score, criteria from ngg_simulation.evaluation_results where session_id = $1',
      [ended.sessionId],
    );
    expect(Number(evaluation?.overall_score)).toBe(80);
    expect(JSON.stringify(evaluation?.criteria)).not.toContain('A learner sentence');
    const [session] = await db.query<{ participant_alias: string | null }>(
      'select participant_alias from ngg_simulation.simulation_sessions where id = $1',
      [ended.sessionId],
    );
    expect(session?.participant_alias).toBeNull();
  });

  it('expires idle sessions', async () => {
    const org = one(
      await db.query<{ id: string }>(`select id from ngg_simulation.organizations`),
    ).id;
    const sim = one(
      await db.query<{ simulation_id: string; id: string }>(
        `select simulation_id, id from ngg_simulation.simulation_versions`,
      ),
    );
    const link = await createLink(db, org, { simulationId: sim.simulation_id, versionId: sim.id });
    const idle = await startSession(db, link.hash);
    await db.query(
      `update ngg_simulation.simulation_sessions set last_activity_at = now() - interval '2 hours' where id = $1`,
      [idle.sessionId],
    );
    const begin = await asApi(db, participant(idle), async (tx) => tx.begin, { commit: true });
    expect(begin?.session_status).toBe('expired');
    expect(
      await sqlState(
        asApi(db, participant(idle), (tx) =>
          tx.query(`select * from ngg_simulation.record_exchange('late', 'x', null)`),
        ),
      ),
    ).toBe('NG410');
  });
});
