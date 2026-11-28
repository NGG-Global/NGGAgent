import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PERMISSION_DENIED,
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
 * Migration 10: workshop admission (order of arrival, policies, limits under concurrency),
 * session limit snapshots, evaluation timing and the audited facilitator controls.
 */

interface Admission extends Record<string, unknown> {
  status: string;
  queue_position: number | null;
  session_id: string | null;
}

interface Participant {
  ticket: string;
  session: { token: string; hash: string };
  sessionId?: string;
}

describe('workshop mode (migration 10)', () => {
  let db: TestDatabase;
  let orgA: string;
  let orgB: string;
  let creatorA: string;
  let viewerA: string;
  let creatorB: string;
  let sim: PublishedSimulation;

  beforeAll(async () => {
    db = await openProject();
    orgA = await createOrg(db, 'workshop-a');
    orgB = await createOrg(db, 'workshop-b');
    creatorA = await createMember(db, orgA, 'creator');
    viewerA = await createMember(db, orgA, 'viewer');
    creatorB = await createMember(db, orgB, 'creator');
    sim = await createPublishedSimulation(db, orgA, 'workshop-main', { maxTurns: 8 });
    await db.query(
      'update ngg_simulation.app_limits set max_concurrent_sessions = 100, max_concurrent_sessions_per_org = 100',
    );
  });
  afterAll(() => db.close());

  /** A workshop as the facilitator configures it, opened unless told otherwise. */
  async function workshop(
    options: {
      capacity?: number;
      policy?: 'open' | 'gradual' | 'manual';
      rate?: number;
      timing?: 'immediate' | 'after_dialogue' | 'manual';
      maxTurns?: number;
      open?: boolean;
    } = {},
  ) {
    const row = one(
      await asApi(
        db,
        { user: creatorA },
        (tx) =>
          tx.query<{ id: string }>(
            `insert into ngg_simulation.workshops
               (organization_id, name, starts_at, ends_at, capacity, version_id, expected_participants,
                expected_duration_minutes, max_turns, admission_policy, admission_rate_per_minute,
                evaluation_timing, request_budget)
             values ($1, 'סדנה בדויה', now() - interval '1 minute', now() + interval '3 hours', $2, $3, 20,
                     15, $4, $5, $6, $7, 500)
             returning id`,
            [
              orgA,
              options.capacity ?? 2,
              sim.versionId,
              options.maxTurns ?? 6,
              options.policy ?? 'open',
              options.rate ?? 5,
              options.timing ?? 'immediate',
            ],
          ),
        { commit: true },
      ),
    );
    if (options.open !== false) await control(creatorA, row.id, 'open');
    const link = await createLink(db, orgA, sim, { workshopId: row.id, maxSessions: 100 });
    return { id: row.id, linkHash: link.hash };
  }

  const control = (user: string, id: string, action: string, value: number | null = null) =>
    asApi(
      db,
      { user },
      (tx) => tx.query(`select ngg_simulation.workshop_control($1, $2, $3)`, [id, action, value]),
      { commit: true },
    );

  const newParticipant = (): Participant => ({ ticket: newToken().hash, session: newToken() });

  const admit = (linkHash: string, p: Participant) =>
    asApi(
      db,
      'none',
      async (tx) => {
        const row = one(
          await tx.query<Admission>(
            `select * from ngg_simulation.workshop_admission(decode($1, 'hex'), decode($2, 'hex'), decode($3, 'hex'), 'משתתף')`,
            [linkHash, p.ticket, p.session.hash],
          ),
        );
        if (row.session_id) p.sessionId = row.session_id;
        return row;
      },
      { commit: true },
    );

  const asParticipant = <T>(p: Participant, fn: (tx: Sql) => Promise<T>) => {
    if (!p.sessionId) throw new Error('not admitted');
    return asApi(db, { participant: { sessionId: p.sessionId, tokenHash: p.session.hash } }, fn, {
      commit: true,
    });
  };

  it('admits in order of arrival up to the simultaneous limit, and the rest wait their turn', async () => {
    const w = await workshop({ capacity: 2 });
    const people = [newParticipant(), newParticipant(), newParticipant(), newParticipant()];
    // One connection: requests one after another (concurrency is covered by the load tests).
    const first: Admission[] = [];
    for (const p of people) first.push(await admit(w.linkHash, p));
    expect(first.map((r) => r.status)).toEqual(['admitted', 'admitted', 'waiting', 'waiting']);
    expect(first.map((r) => r.queue_position)).toEqual([null, null, 1, 2]);

    // A slot frees up. The fourth participant asks first but the third is ahead of them.
    await asParticipant(people[0] as Participant, (tx) =>
      tx.query(`select ngg_simulation.finish_session('participant')`),
    );
    expect((await admit(w.linkHash, people[3] as Participant)).status).toBe('waiting');
    expect((await admit(w.linkHash, people[2] as Participant)).status).toBe('admitted');
    expect((await admit(w.linkHash, people[3] as Participant)).queue_position).toBe(1);

    const active = one(
      await db.query<{ n: string }>(
        `select count(*) as n from ngg_simulation.simulation_sessions where workshop_id = $1 and status = 'active'`,
        [w.id],
      ),
    );
    expect(Number(active.n)).toBe(2);
  });

  it('keeps queue order when the database limits are lower than the workshop limit', async () => {
    const [before] = await db.query<{ n: number }>(
      'select max_concurrent_sessions_per_org as n from ngg_simulation.app_limits',
    );
    // Only this test's sessions count: earlier tests leave sessions active in the organisation.
    const [busy] = await db.query<{ n: string }>(
      `select count(*) as n from ngg_simulation.simulation_sessions
        where organization_id = $1 and status = 'active'`,
      [orgA],
    );
    await db.query('update ngg_simulation.app_limits set max_concurrent_sessions_per_org = $1', [
      Number(busy?.n ?? 0) + 1,
    ]);
    try {
      const w = await workshop({ capacity: 3 });
      const people = [newParticipant(), newParticipant(), newParticipant()];
      const first: Admission[] = [];
      for (const p of people) first.push(await admit(w.linkHash, p));
      // The workshop allows 3, the database 1 more: the rest wait in order.
      expect(first.map((r) => r.status)).toEqual(['admitted', 'waiting', 'waiting']);
      expect(first.map((r) => r.queue_position)).toEqual([null, 1, 2]);
      await asParticipant(people[0] as Participant, (tx) =>
        tx.query(`select ngg_simulation.finish_session('participant')`),
      );
      // The third asks first, but the second is ahead.
      expect((await admit(w.linkHash, people[2] as Participant)).status).toBe('waiting');
      expect((await admit(w.linkHash, people[1] as Participant)).status).toBe('admitted');
    } finally {
      await db.query('update ngg_simulation.app_limits set max_concurrent_sessions_per_org = $1', [
        before?.n ?? 100,
      ]);
    }
  });

  it('slows down a waiting page that asks too often, keeping its place', async () => {
    const [before] = await db.query<{ n: number }>(
      'select requests_per_minute_per_session as n from ngg_simulation.app_limits',
    );
    await db.query('update ngg_simulation.app_limits set requests_per_minute_per_session = 1');
    try {
      const w = await workshop({ capacity: 1 });
      const [a, b] = [newParticipant(), newParticipant()];
      expect((await admit(w.linkHash, a)).status).toBe('admitted');
      expect((await admit(w.linkHash, b)).status).toBe('waiting');
      // One more question within the minute is allowed, the next one is not.
      expect((await admit(w.linkHash, b)).status).toBe('waiting');
      expect((await admit(w.linkHash, b)).status).toBe('rate_limited');
      const [ticket] = await db.query<{ status: string }>(
        `select status from ngg_simulation.workshop_admissions where workshop_id = $1 and status = 'waiting'`,
        [w.id],
      );
      expect(ticket?.status).toBe('waiting');
    } finally {
      await db.query('update ngg_simulation.app_limits set requests_per_minute_per_session = $1', [
        before?.n ?? 30,
      ]);
    }
  });

  it('skips participants who left the queue, and puts a returning one at the end', async () => {
    const w = await workshop({ capacity: 1 });
    const [a, b, c] = [newParticipant(), newParticipant(), newParticipant()];
    await admit(w.linkHash, a);
    await admit(w.linkHash, b);
    await admit(w.linkHash, c);
    await asApi(
      db,
      'none',
      (tx) =>
        tx.query(`select ngg_simulation.workshop_ticket_leave(decode($1, 'hex'))`, [b.ticket]),
      { commit: true },
    );
    expect((await admit(w.linkHash, c)).queue_position).toBe(1);
    expect((await admit(w.linkHash, b)).queue_position).toBe(2);
  });

  it('follows the gradual and manual admission policies', async () => {
    const gradual = await workshop({ capacity: 10, policy: 'gradual', rate: 1 });
    const g = [newParticipant(), newParticipant()];
    expect((await admit(gradual.linkHash, g[0] as Participant)).status).toBe('admitted');
    // A free slot, but the rate allows one admission a minute.
    expect((await admit(gradual.linkHash, g[1] as Participant)).status).toBe('waiting');

    const manual = await workshop({ capacity: 10, policy: 'manual' });
    const m = [newParticipant(), newParticipant()];
    expect((await admit(manual.linkHash, m[0] as Participant)).status).toBe('waiting');
    await control(creatorA, manual.id, 'admit', 1);
    expect((await admit(manual.linkHash, m[0] as Participant)).status).toBe('admitted');
    expect((await admit(manual.linkHash, m[1] as Participant)).status).toBe('waiting');
    const row = one(
      await db.query<{ admit_quota: number }>(
        'select admit_quota from ngg_simulation.workshops where id = $1',
        [manual.id],
      ),
    );
    expect(row.admit_quota).toBe(0);
  });

  it('reports not started, paused and closed; cancelling the queue says full, closing says closed', async () => {
    const w = await workshop({ capacity: 1, open: false });
    const [a, b] = [newParticipant(), newParticipant()];
    expect(await admit(w.linkHash, a)).toMatchObject({ status: 'not_started', queue_position: 1 });
    await control(creatorA, w.id, 'open');
    await control(creatorA, w.id, 'pause_admissions');
    expect(await admit(w.linkHash, a)).toMatchObject({ status: 'paused', queue_position: 1 });
    await control(creatorA, w.id, 'resume_admissions');
    expect((await admit(w.linkHash, a)).status).toBe('admitted');
    expect((await admit(w.linkHash, b)).status).toBe('waiting');
    await control(creatorA, w.id, 'cancel_waiting');
    expect((await admit(w.linkHash, b)).status).toBe('full');
    const c = newParticipant();
    expect((await admit(w.linkHash, c)).status).toBe('waiting');
    await control(creatorA, w.id, 'close');
    expect((await admit(w.linkHash, b)).status).toBe('closed');
    expect((await admit(w.linkHash, c)).status).toBe('closed');
    expect((await admit(w.linkHash, newParticipant())).status).toBe('closed');
    // The admitted participant's conversation continues.
    const state = await asParticipant(a, (tx) =>
      tx.query<{ status: string }>(
        `select status from ngg_simulation.simulation_sessions where id = $1`,
        [a.sessionId],
      ),
    );
    expect(one(state).status).toBe('active');
  });

  it('snapshots the turn limit at admission, so a lower limit never shortens a conversation', async () => {
    const w = await workshop({ capacity: 5, maxTurns: 4 });
    const p = newParticipant();
    await admit(w.linkHash, p);
    await asApi(
      db,
      { user: creatorA },
      (tx) => tx.query('update ngg_simulation.workshops set max_turns = 2 where id = $1', [w.id]),
      { commit: true },
    );
    const later = newParticipant();
    await admit(w.linkHash, later);
    const rows = await db.query<{ id: string; max_turns: number }>(
      'select id, max_turns from ngg_simulation.simulation_sessions where id = any($1)',
      [[p.sessionId, later.sessionId]],
    );
    const turns = Object.fromEntries(rows.map((r) => [r.id, r.max_turns]));
    expect(turns[p.sessionId ?? '']).toBe(4);
    expect(turns[later.sessionId ?? '']).toBe(2);
  });

  it('tells an admitted participant only their own workshop budget', async () => {
    const w = await workshop({ capacity: 2 });
    const p = newParticipant();
    await admit(w.linkHash, p);
    const row = one(
      await asParticipant(p, (tx) =>
        tx.query<{ workshop_id: string; request_budget: number; max_turns: number }>(
          'select * from ngg_simulation.participant_workshop_budget()',
        ),
      ),
    );
    expect(row).toEqual({ workshop_id: w.id, request_budget: 500, max_turns: 6 });
  });

  it('gives an admitted participant who asks again the same session, with a new credential', async () => {
    const w = await workshop({ capacity: 2 });
    const p = newParticipant();
    const first = await admit(w.linkHash, p);
    const oldHash = p.session.hash;
    p.session = newToken();
    const again = await admit(w.linkHash, p);
    expect(again).toMatchObject({ status: 'admitted', session_id: first.session_id });
    const begin = (tokenHash: string) =>
      asApi(db, { participant: { sessionId: p.sessionId ?? '', tokenHash } }, (tx) =>
        Promise.resolve(tx.begin?.status),
      );
    expect(await begin(oldHash)).toBe('invalid');
    expect(await begin(p.session.hash)).toBe('ok');
  });

  it('schedules feedback by the workshop timing, the facilitator release and cancellation', async () => {
    const gate = (p: Participant) =>
      asParticipant(p, async (tx) =>
        one(
          await tx.query<{ allowed: boolean; reason: string }>(
            'select * from ngg_simulation.participant_evaluation_gate()',
          ),
        ),
      );
    const manual = await workshop({ capacity: 4, timing: 'manual' });
    const p = newParticipant();
    await admit(manual.linkHash, p);
    expect(await gate(p)).toEqual({ allowed: false, reason: 'facilitator' });
    await control(creatorA, manual.id, 'release_evaluations');
    expect(await gate(p)).toEqual({ allowed: true, reason: 'immediate' });
    await control(creatorA, manual.id, 'defer_evaluations');
    expect(await gate(p)).toEqual({ allowed: false, reason: 'paused' });

    // After dialogue: with 2 of 4 active, more than a quarter are still talking.
    const later = await workshop({ capacity: 4, timing: 'after_dialogue' });
    const [x, y] = [newParticipant(), newParticipant()];
    await admit(later.linkHash, x);
    await admit(later.linkHash, y);
    expect(await gate(x)).toEqual({ allowed: false, reason: 'after_dialogue' });
    await asParticipant(y, (tx) => tx.query(`select ngg_simulation.finish_session('participant')`));
    expect(await gate(y)).toEqual({ allowed: true, reason: 'immediate' });

    const cancelled = one(
      await asApi(
        db,
        { user: creatorA },
        (tx) =>
          tx.query<{ n: number }>(
            'select ngg_simulation.cancel_workshop_evaluations($1, null) as n',
            [later.id],
          ),
        { commit: true },
      ),
    );
    // Only finished conversations: x is still talking and keeps its feedback.
    expect(cancelled.n).toBe(1);
    expect(await gate(y)).toEqual({ allowed: false, reason: 'cancelled' });
    expect((await gate(x)).reason).not.toBe('cancelled');
    const requested = one(
      await db.query<{ at: string | null }>(
        'select evaluation_requested_at as at from ngg_simulation.simulation_sessions where id = $1',
        [y.sessionId],
      ),
    );
    expect(requested.at).not.toBeNull();
  });

  it('lets only the organisation’s editors control a workshop, and audits every action', async () => {
    const w = await workshop({ capacity: 2 });
    expect(await sqlState(control(viewerA, w.id, 'pause_admissions'))).toBe('NG404');
    expect(await sqlState(control(creatorB, w.id, 'pause_admissions'))).toBe('NG404');
    expect(await sqlState(control(creatorA, w.id, 'set_simultaneous', 0))).toBe('NG422');
    expect(await sqlState(control(creatorA, w.id, 'fly'))).toBe('NG422');
    await control(creatorA, w.id, 'set_simultaneous', 3);
    await control(creatorA, w.id, 'close');
    expect(await sqlState(control(creatorA, w.id, 'open'))).toBe('NG409');
    const audit = await db.query<{ action: string }>(
      `select action from ngg_simulation.audit_events where target_id = $1 order by id`,
      [w.id],
    );
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['workshop.open', 'workshop.set_simultaneous', 'workshop.close']),
    );
  });

  it('keeps the waiting room readable to the organisation only, and never by ticket hash', async () => {
    const w = await workshop({ capacity: 1 });
    await admit(w.linkHash, newParticipant());
    await admit(w.linkHash, newParticipant());
    const mine = await asApi(db, { user: viewerA }, (tx) =>
      tx.query('select status from ngg_simulation.workshop_admissions where workshop_id = $1', [
        w.id,
      ]),
    );
    expect(mine).toHaveLength(2);
    const other = await asApi(db, { user: creatorB }, (tx) =>
      tx.query('select status from ngg_simulation.workshop_admissions where workshop_id = $1', [
        w.id,
      ]),
    );
    expect(other).toEqual([]);
    expect(
      await sqlState(
        asApi(db, { user: creatorA }, (tx) =>
          tx.query('select ticket_hash from ngg_simulation.workshop_admissions'),
        ),
      ),
    ).toBe(PERMISSION_DENIED);
  });

  it('exposes the database limits for capacity planning and purges old tickets', async () => {
    const limits = one(
      await asApi(db, { user: creatorA }, (tx) =>
        tx.query<{ max_concurrent_sessions_per_org: number; link_redemptions_per_minute: number }>(
          'select * from ngg_simulation.session_limits()',
        ),
      ),
    );
    expect(limits.max_concurrent_sessions_per_org).toBe(100);
    expect(limits.link_redemptions_per_minute).toBe(20);
    const w = await workshop({ capacity: 1 });
    await admit(w.linkHash, newParticipant());
    await db.query(
      `update ngg_simulation.workshops set starts_at = now() - interval '10 days', ends_at = now() - interval '8 days' where id = $1`,
      [w.id],
    );
    const removed = one(
      await asApi(db, 'none', (tx) =>
        tx.query<{ n: number }>('select ngg_simulation.purge_workshop_tickets() as n'),
      ),
    );
    expect(removed.n).toBeGreaterThanOrEqual(1);
  });

  it('is not reachable through the Supabase Data API roles', async () => {
    for (const call of [
      `select * from ngg_simulation.workshop_admission('\\x00', '\\x00', '\\x00', null)`,
      `select ngg_simulation.workshop_control(gen_random_uuid(), 'open', null)`,
      `select * from ngg_simulation.session_limits()`,
      `select * from ngg_simulation.workshop_admissions`,
    ]) {
      for (const role of ['anon', 'authenticated', 'service_role'] as const) {
        expect(await sqlState(asSupabase(db, role, creatorA, (tx) => tx.query(call)))).toBe(
          PERMISSION_DENIED,
        );
      }
    }
  });
});
