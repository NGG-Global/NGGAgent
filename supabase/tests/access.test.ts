import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PERMISSION_DENIED,
  RLS_VIOLATION,
  asApi,
  asSupabase,
  createLink,
  createMember,
  createOrg,
  createPublishedSimulation,
  newToken,
  one,
  openProject,
  sqlState,
} from './harness';
import type { PublishedSimulation, Sql, TestDatabase } from './harness';

/**
 * Migration 11: link access codes, sign-in, per-link concurrency and restarts, unpublishing,
 * organisation branding and retention, and participant self-deletion.
 */

interface Entry extends Record<string, unknown> {
  status: string;
  queue_position: number | null;
  session_id: string | null;
}

const codeHash = (salt: Buffer, code: string) =>
  createHash('sha256')
    .update(Buffer.concat([salt, Buffer.from(code, 'utf8')]))
    .digest('hex');

describe('publishing and participant access (migration 11)', () => {
  let db: TestDatabase;
  let orgA: string;
  let orgB: string;
  let adminA: string;
  let creatorA: string;
  let viewerA: string;
  let memberB: string;
  let sim: PublishedSimulation;

  beforeAll(async () => {
    db = await openProject();
    orgA = await createOrg(db, 'access-a');
    orgB = await createOrg(db, 'access-b');
    adminA = await createMember(db, orgA, 'org_admin');
    creatorA = await createMember(db, orgA, 'creator');
    viewerA = await createMember(db, orgA, 'viewer');
    memberB = await createMember(db, orgB, 'creator');
    sim = await createPublishedSimulation(db, orgA, 'access-main', { maxTurns: 8 });
    await db.query(
      'update ngg_simulation.app_limits set max_concurrent_sessions = 100, max_concurrent_sessions_per_org = 100',
    );
  });
  afterAll(() => db.close());

  /** A link with options, as the API creates it (the code is hashed with a per-link salt). */
  async function link(
    options: {
      code?: string;
      signIn?: boolean;
      maxConcurrent?: number;
      maxRestarts?: number;
      simulation?: PublishedSimulation;
    } = {},
  ) {
    const created = await createLink(db, orgA, options.simulation ?? sim, { maxSessions: 100 });
    const salt = randomBytes(16);
    await db.query(
      `update ngg_simulation.participant_links
          set access_code_hash = $2, access_code_salt = $3, require_sign_in = $4,
              max_concurrent = $5, max_restarts = $6
        where id = $1`,
      [
        created.linkId,
        options.code ? Buffer.from(codeHash(salt, options.code), 'hex') : null,
        options.code ? salt : null,
        options.signIn ?? false,
        options.maxConcurrent ?? null,
        options.maxRestarts ?? null,
      ],
    );
    return { ...created, salt };
  }

  const enter = (
    linkHash: string,
    session: { hash: string },
    access: { code?: string | null; salt?: Buffer; userId?: string } = {},
  ) =>
    asApi(
      db,
      'none',
      async (tx) =>
        one(
          await tx.query<Entry>(
            `select * from ngg_simulation.enter_link(decode($1, 'hex'), decode($2, 'hex'), decode($3, 'hex'),
               'משתתף', $4, $5)`,
            [
              linkHash,
              newToken().hash,
              session.hash,
              access.code && access.salt
                ? Buffer.from(codeHash(access.salt, access.code), 'hex')
                : null,
              access.userId ?? null,
            ],
          ),
        ),
      { commit: true },
    );

  const asParticipant = <T>(
    sessionId: string,
    session: { hash: string },
    fn: (tx: Sql) => Promise<T>,
  ) => asApi(db, { participant: { sessionId, tokenHash: session.hash } }, fn, { commit: true });

  it('requires the access code, refuses a wrong one and locks after repeated failures', async () => {
    const l = await link({ code: 'K7M2Q9XA' });
    const [access] = await asApi(db, 'none', (tx) =>
      tx.query<{ status: string; requires_code: boolean; require_sign_in: boolean }>(
        `select status, requires_code, require_sign_in from ngg_simulation.link_access(decode($1, 'hex'))`,
        [l.hash],
      ),
    );
    expect(access).toEqual({ status: 'ok', requires_code: true, require_sign_in: false });
    expect((await enter(l.hash, newToken())).status).toBe('code_required');
    expect((await enter(l.hash, newToken(), { code: 'WRONG000', salt: l.salt })).status).toBe(
      'code_invalid',
    );
    expect((await enter(l.hash, newToken(), { code: 'K7M2Q9XA', salt: l.salt })).status).toBe(
      'started',
    );
    for (let i = 0; i < 19; i += 1) {
      await enter(l.hash, newToken(), { code: `BAD${i}XXXX`, salt: l.salt });
    }
    // 20 failures within 15 minutes: even the right code waits.
    expect((await enter(l.hash, newToken(), { code: 'K7M2Q9XA', salt: l.salt })).status).toBe(
      'code_locked',
    );
  });

  it('admits signed-in members only when the link requires sign-in, and records who', async () => {
    const l = await link({ signIn: true });
    expect((await enter(l.hash, newToken())).status).toBe('sign_in_required');
    expect((await enter(l.hash, newToken(), { userId: memberB })).status).toBe('not_member');
    const entry = await enter(l.hash, newToken(), { userId: viewerA });
    expect(entry.status).toBe('started');
    const [row] = await db.query<{ participant_user_id: string }>(
      'select participant_user_id from ngg_simulation.simulation_sessions where id = $1',
      [entry.session_id],
    );
    expect(row?.participant_user_id).toBe(viewerA);
  });

  it('keeps conversations in progress through a link within its own limit', async () => {
    const l = await link({ maxConcurrent: 1 });
    const first = newToken();
    const a = await enter(l.hash, first);
    expect(a.status).toBe('started');
    expect((await enter(l.hash, newToken())).status).toBe('link_full');
    await asParticipant(a.session_id ?? '', first, (tx) =>
      tx.query(`select ngg_simulation.finish_session('participant')`),
    );
    expect((await enter(l.hash, newToken())).status).toBe('started');
  });

  it("allows restarts within the link's allowance and keeps the signed-in participant", async () => {
    const none = await link({ maxRestarts: 0 });
    const token = newToken();
    const a = await enter(none.hash, token);
    const [refused] = await asParticipant(a.session_id ?? '', token, (tx) =>
      tx.query<{ status: string }>(
        `select status from ngg_simulation.restart_link_session(decode($1, 'hex'))`,
        [newToken().hash],
      ),
    );
    expect(refused?.status).toBe('restart_limit');

    const once = await link({ maxRestarts: 1, signIn: true });
    const t1 = newToken();
    const b = await enter(once.hash, t1, { userId: creatorA });
    const t2 = newToken();
    const [restarted] = await asParticipant(b.session_id ?? '', t1, (tx) =>
      tx.query<{ status: string; session_id: string }>(
        `select status, session_id from ngg_simulation.restart_link_session(decode($1, 'hex'))`,
        [t2.hash],
      ),
    );
    expect(restarted?.status).toBe('ok');
    const [next] = await db.query<{ participant_user_id: string }>(
      'select participant_user_id from ngg_simulation.simulation_sessions where id = $1',
      [restarted?.session_id],
    );
    expect(next?.participant_user_id).toBe(creatorA);
    const [again] = await asParticipant(restarted?.session_id ?? '', t2, (tx) =>
      tx.query<{ status: string }>(
        `select status from ngg_simulation.restart_link_session(decode($1, 'hex'))`,
        [newToken().hash],
      ),
    );
    expect(again?.status).toBe('restart_limit');
  });

  it('unpublishes for editors only; links stop admitting and started sessions keep going', async () => {
    const other = await createPublishedSimulation(db, orgA, 'access-unpublish', { maxTurns: 6 });
    const l = await link({ simulation: other });
    const token = newToken();
    const started = await enter(l.hash, token);
    const unpublish = (user: string) =>
      asApi(
        db,
        { user },
        (tx) =>
          tx.query<{ n: number }>('select ngg_simulation.unpublish_simulation($1) as n', [
            other.simulationId,
          ]),
        { commit: true },
      );
    expect(await sqlState(unpublish(viewerA))).toBe('NG404');
    expect(await sqlState(unpublish(memberB))).toBe('NG404');
    expect(one(await unpublish(creatorA)).n).toBe(1);
    expect(await sqlState(unpublish(creatorA))).toBe('NG409');

    expect((await enter(l.hash, newToken())).status).toBe('unavailable');
    const [version] = await db.query<{ status: string }>(
      'select status from ngg_simulation.simulation_versions where id = $1',
      [other.versionId],
    );
    expect(version?.status).toBe('retired');
    // The participant who had started can still end their conversation.
    const [ended] = await asParticipant(started.session_id ?? '', token, (tx) =>
      tx.query<{ r: string }>(`select ngg_simulation.finish_session('participant') as r`),
    );
    expect(ended?.r).toBe('ended');
    const [audit] = await db.query<{ n: string }>(
      `select count(*) as n from ngg_simulation.audit_events where action = 'simulation.unpublish'`,
    );
    expect(Number(audit?.n)).toBe(1);
  });

  it('lets organisation administrators set branding, members read it, and links show it', async () => {
    const write = (user: string, color: string) =>
      asApi(
        db,
        { user },
        (tx) =>
          tx.query(
            `insert into ngg_simulation.organization_branding
               (organization_id, display_name, primary_color, welcome_message, completion_message,
                logo, logo_mime, logo_updated_at, transcript_retention_days)
             values ($1, 'לקוח בדוי', $2, 'ברוכים הבאים', 'תודה', $3, 'image/png', now(), 30)
             on conflict (organization_id) do update set primary_color = excluded.primary_color`,
            [orgA, color, Buffer.from([0x89, 0x50, 0x4e, 0x47])],
          ),
        { commit: true },
      );
    expect(await sqlState(write(creatorA, '#123456'))).toBe(RLS_VIOLATION);
    await write(adminA, '#5b2a86');
    const read = (user: string) =>
      asApi(db, { user }, (tx) =>
        tx.query<{ display_name: string }>(
          'select display_name from ngg_simulation.organization_branding',
        ),
      );
    expect((await read(viewerA)).map((r) => r.display_name)).toEqual(['לקוח בדוי']);
    expect(await read(memberB)).toEqual([]);
    expect(await sqlState(write(adminA, 'magenta'))).toBe('23514');

    const l = await link();
    const [brand] = await asApi(db, 'none', (tx) =>
      tx.query<Record<string, unknown>>(
        `select display_name, primary_color, welcome_message, has_logo, retention_days
           from ngg_simulation.link_branding(decode($1, 'hex'))`,
        [l.hash],
      ),
    );
    expect(brand).toEqual({
      display_name: 'לקוח בדוי',
      primary_color: '#5b2a86',
      welcome_message: 'ברוכים הבאים',
      has_logo: true,
      retention_days: 30,
    });
    const [logo] = await asApi(db, 'none', (tx) =>
      tx.query<{ logo_mime: string }>(
        `select logo_mime from ngg_simulation.link_logo(decode($1, 'hex'))`,
        [l.hash],
      ),
    );
    expect(logo?.logo_mime).toBe('image/png');
    await db.query('update ngg_simulation.participant_links set revoked_at = now() where id = $1', [
      l.linkId,
    ]);
    expect(
      await asApi(db, 'none', (tx) =>
        tx.query(`select * from ngg_simulation.link_branding(decode($1, 'hex'))`, [l.hash]),
      ),
    ).toEqual([]);
  });

  it('lets a participant delete their own conversation and feedback', async () => {
    const l = await link();
    const token = newToken();
    const entry = await enter(l.hash, token);
    const sessionId = entry.session_id ?? '';
    await db.query(
      `update ngg_simulation.simulation_sessions
          set engine_state = '{"memory":[{"turn":1,"text":"note"}]}' where id = $1`,
      [sessionId],
    );
    await asParticipant(sessionId, token, (tx) =>
      tx.query(`select ngg_simulation.participant_delete_session()`),
    );
    const [messages] = await db.query<{ n: string }>(
      'select count(*) as n from ngg_simulation.conversation_messages where session_id = $1',
      [sessionId],
    );
    expect(Number(messages?.n)).toBe(0);
    const [session] = await db.query<{
      status: string;
      deleted: boolean;
      alias: string | null;
      state: unknown;
    }>(
      `select status, deleted_by_participant_at is not null as deleted, participant_alias as alias,
              engine_state as state
         from ngg_simulation.simulation_sessions where id = $1`,
      [sessionId],
    );
    expect(session).toEqual({ status: 'ended', deleted: true, alias: null, state: {} });
    const [brand] = await asParticipant(sessionId, token, (tx) =>
      tx.query<{ removed: boolean }>('select removed from ngg_simulation.participant_branding()'),
    );
    expect(brand?.removed).toBe(true);
    const [restart] = await asParticipant(sessionId, token, (tx) =>
      tx.query<{ status: string }>(
        `select status from ngg_simulation.restart_link_session(decode($1, 'hex'))`,
        [newToken().hash],
      ),
    );
    expect(restart?.status).toBe('removed');
  });

  it("applies an organisation's shorter retention to its own transcripts only", async () => {
    const l = await link();
    const token = newToken();
    const entry = await enter(l.hash, token);
    const simB = await createPublishedSimulation(db, orgB, 'access-b-retention', { maxTurns: 6 });
    const lb = await createLink(db, orgB, simB, { maxSessions: 10 });
    const entryB = await enter(lb.hash, newToken());
    // A third session whose transcript the platform's retention already removed.
    const entryC = await enter(lb.hash, newToken());
    await db.query(
      `update ngg_simulation.simulation_sessions
          set status = 'ended', ended_at = now() - interval '40 days',
              engine_state = '{"memory":[{"turn":1,"text":"note"}]}'
        where id = any($1::uuid[])`,
      [[entry.session_id, entryB.session_id, entryC.session_id]],
    );
    await db.query(
      `update ngg_simulation.simulation_sessions set transcript_purged_at = now() where id = $1`,
      [entryC.session_id],
    );
    const [result] = await asApi(
      db,
      'none',
      (tx) =>
        tx.query<{ r: Record<string, number> }>(
          'select ngg_simulation.apply_organization_retention() as r',
        ),
      { commit: true },
    );
    expect(result?.r.organization_sessions_purged).toBeGreaterThanOrEqual(1);
    const rows = await db.query<{ id: string; purged: boolean }>(
      `select id, transcript_purged_at is not null as purged from ngg_simulation.simulation_sessions
        where id = any($1::uuid[])`,
      [[entry.session_id, entryB.session_id]],
    );
    expect(Object.fromEntries(rows.map((r) => [r.id, r.purged]))).toEqual({
      [entry.session_id ?? '']: true,
      [entryB.session_id ?? '']: false,
    });
    // Session notes go with the transcript, whichever retention removed it.
    const notes = await db.query<{ id: string; empty: boolean }>(
      `select id, engine_state = '{}'::jsonb as empty from ngg_simulation.simulation_sessions
        where id = any($1::uuid[])`,
      [[entry.session_id, entryB.session_id, entryC.session_id]],
    );
    expect(Object.fromEntries(notes.map((r) => [r.id, r.empty]))).toEqual({
      [entry.session_id ?? '']: true,
      [entryB.session_id ?? '']: false,
      [entryC.session_id ?? '']: true,
    });
    expect(result?.r.session_notes_cleared).toBeGreaterThanOrEqual(1);
  });

  it('gives the Supabase Data API roles no access to the new table and functions', async () => {
    for (const call of [
      `select * from ngg_simulation.organization_branding`,
      `select * from ngg_simulation.enter_link(null, null, null, null, null, null)`,
      `select * from ngg_simulation.link_access(null)`,
      `select * from ngg_simulation.link_logo(null)`,
      `select ngg_simulation.unpublish_simulation(null)`,
      `select ngg_simulation.participant_delete_session()`,
      `select ngg_simulation.apply_organization_retention()`,
    ]) {
      for (const role of ['anon', 'authenticated', 'service_role'] as const) {
        expect(await sqlState(asSupabase(db, role, creatorA, (tx) => tx.query(call)))).toBe(
          PERMISSION_DENIED,
        );
      }
    }
    // The code hash and salt are never readable by the API role either.
    expect(
      await sqlState(
        asApi(db, { user: creatorA }, (tx) =>
          tx.query('select access_code_hash from ngg_simulation.participant_links'),
        ),
      ),
    ).toBe(PERMISSION_DENIED);
  });
});
