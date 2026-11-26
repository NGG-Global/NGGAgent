import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EVALUATOR_INSTRUCTIONS,
  HIDDEN_MOTIVATION,
  PERMISSION_DENIED,
  SYSTEM_PROMPT,
  asApi,
  createAuthUser,
  createLink,
  createMember,
  createOrg,
  createPublishedSimulation,
  newToken,
  one,
  openProject,
  provisionProfile,
  sqlState,
  startSession,
} from './harness';
import type { PublishedSimulation, TestDatabase } from './harness';

describe('cross-organisation isolation', () => {
  let db: TestDatabase;
  let orgA: string;
  let orgB: string;
  let creatorA: string;
  let creatorB: string;
  let simB: PublishedSimulation;
  let simA: PublishedSimulation;

  beforeAll(async () => {
    db = await openProject();
    orgA = await createOrg(db, 'client-a');
    orgB = await createOrg(db, 'client-b');
    creatorA = await createMember(db, orgA, 'creator');
    creatorB = await createMember(db, orgB, 'creator');
    simA = await createPublishedSimulation(db, orgA, 'talk-a');
    simB = await createPublishedSimulation(db, orgB, 'talk-b');
    const link = await createLink(db, orgB, simB);
    const session = await startSession(db, link.hash);
    expect(session.status).toBe('ok');
    await db.query(
      `insert into ngg_simulation.knowledge_bases (organization_id, name) values ($1, 'B policies')`,
      [orgB],
    );
  });
  afterAll(() => db.close());

  it("shows a creator nothing from another organisation's tables", async () => {
    for (const table of [
      'simulations',
      'simulation_versions',
      'character_configs',
      'behavioral_rules',
      'evaluation_rubrics',
      'participant_links',
      'simulation_sessions',
      'conversation_messages',
      'knowledge_bases',
      'workshops',
      'usage_events',
      'audit_events',
    ]) {
      const rows = await asApi(db, { user: creatorA }, (tx) =>
        tx.query(`select organization_id from ngg_simulation.${table} where organization_id = $1`, [
          orgB,
        ]),
      );
      expect(rows, table).toEqual([]);
    }
    const orgs = await asApi(db, { user: creatorA }, (tx) =>
      tx.query<{ slug: string }>('select slug from ngg_simulation.organizations'),
    );
    expect(orgs.map((row) => row.slug)).toEqual(['client-a']);
  });

  it('does not show members of other organisations', async () => {
    const profiles = await asApi(db, { user: creatorA }, (tx) =>
      tx.query<{ user_id: string }>('select user_id from ngg_simulation.profiles'),
    );
    expect(profiles.map((row) => row.user_id)).not.toContain(creatorB);
  });

  it('refuses inserts into another organisation', async () => {
    const insert = asApi(db, { user: creatorA }, (tx) =>
      tx.query(
        `insert into ngg_simulation.simulations (organization_id, slug, reference, title, category)
         values ($1, 'intrusion', 'SIM-777', 'x', 'other')`,
        [orgB],
      ),
    );
    expect(await sqlState(insert)).toBe(PERMISSION_DENIED);
  });

  it("refuses rows in the creator's own organisation that point at another organisation's data", async () => {
    // A version in org A attached to org B's simulation: blocked by the composite key.
    const version = asApi(db, { user: creatorA }, (tx) =>
      tx.query(
        `insert into ngg_simulation.simulation_versions
           (organization_id, simulation_id, version, title, summary, estimated_minutes, max_turns)
         values ($1, $2, 9, 'x', 'x', 5, 4)`,
        [orgA, simB.simulationId],
      ),
    );
    expect(await sqlState(version)).toBe('23503');
    // A link in org A to org B's published version.
    const link = asApi(db, { user: creatorA }, (tx) =>
      tx.query(
        `insert into ngg_simulation.participant_links
           (organization_id, simulation_id, version_id, token_hash, expires_at)
         values ($1, $2, $3, decode($4, 'hex'), now() + interval '1 day')`,
        [orgA, simB.simulationId, simB.versionId, newToken().hash],
      ),
    );
    expect(await sqlState(link)).toBe('23503');
  });

  it("cannot update or delete another organisation's rows", async () => {
    const updated = await asApi(db, { user: creatorA }, (tx) =>
      tx.query(
        `update ngg_simulation.simulations set title = 'hijacked' where id = $1 returning id`,
        [simB.simulationId],
      ),
    );
    expect(updated).toEqual([]);
    const deleted = await asApi(db, { user: creatorA }, (tx) =>
      tx.query(
        `delete from ngg_simulation.knowledge_bases where organization_id = $1 returning id`,
        [orgB],
      ),
    );
    expect(deleted).toEqual([]);
  });

  it('cannot move a row to another organisation (no privilege on organization_id)', async () => {
    const move = asApi(db, { user: creatorA }, (tx) =>
      tx.query(`update ngg_simulation.simulations set organization_id = $1 where id = $2`, [
        orgB,
        simA.simulationId,
      ]),
    );
    expect(await sqlState(move)).toBe(PERMISSION_DENIED);
  });

  it('records the acting user as creator whatever the request says', async () => {
    const [row] = await asApi(db, { user: creatorA }, (tx) =>
      tx.query<{ created_by: string }>(
        `insert into ngg_simulation.knowledge_bases (organization_id, name) values ($1, 'A notes')
         returning created_by`,
        [orgA],
      ),
    );
    expect(row?.created_by).toBe(creatorA);
    const spoof = asApi(db, { user: creatorA }, (tx) =>
      tx.query(
        `insert into ngg_simulation.knowledge_bases (organization_id, name, created_by) values ($1, 'x', $2)`,
        [orgA, creatorB],
      ),
    );
    expect(await sqlState(spoof)).toBe(PERMISSION_DENIED);
  });
});

describe('roles inside an organisation', () => {
  let db: TestDatabase;
  let org: string;
  let otherOrg: string;
  let admin: string;
  let creator: string;
  let viewer: string;
  let platformAdmin: string;
  let sim: PublishedSimulation;

  beforeAll(async () => {
    db = await openProject();
    org = await createOrg(db, 'client-a');
    otherOrg = await createOrg(db, 'client-b');
    admin = await createMember(db, org, 'org_admin');
    creator = await createMember(db, org, 'creator');
    viewer = await createMember(db, org, 'viewer');
    platformAdmin = await createAuthUser(db, 'platform');
    await provisionProfile(db, platformAdmin, { platformAdmin: true });
    sim = await createPublishedSimulation(db, org, 'talk');
    await createLink(db, org, sim);
    await db.query(
      `insert into ngg_simulation.knowledge_bases (id, organization_id, name) values (gen_random_uuid(), $1, 'KB')`,
      [org],
    );
  });
  afterAll(() => db.close());

  it('lets viewers read simulations but not hidden configuration, links or documents', async () => {
    const visible = await asApi(db, { user: viewer }, (tx) =>
      tx.query('select id from ngg_simulation.simulations'),
    );
    expect(visible).toHaveLength(1);
    for (const table of [
      'character_configs',
      'behavioral_rules',
      'evaluation_rubrics',
      'participant_links',
      'knowledge_documents',
    ]) {
      const rows = await asApi(db, { user: viewer }, (tx) =>
        tx.query(`select organization_id from ngg_simulation.${table}`),
      );
      expect(rows, table).toEqual([]);
    }
  });

  it('lets creators read the hidden configuration they author', async () => {
    const [row] = await asApi(db, { user: creator }, (tx) =>
      tx.query<{ system_prompt: string; motivation: string }>(
        `select system_prompt, hidden_persona ->> 'hiddenMotivation' as motivation from ngg_simulation.character_configs`,
      ),
    );
    expect(row).toEqual({ system_prompt: SYSTEM_PROMPT, motivation: HIDDEN_MOTIVATION });
    const [rubric] = await asApi(db, { user: creator }, (tx) =>
      tx.query<{ evaluator_instructions: string }>(
        'select evaluator_instructions from ngg_simulation.evaluation_rubrics',
      ),
    );
    expect(rubric?.evaluator_instructions).toBe(EVALUATOR_INSTRUCTIONS);
  });

  it('refuses writes by viewers', async () => {
    const insert = asApi(db, { user: viewer }, (tx) =>
      tx.query(
        `insert into ngg_simulation.simulations (organization_id, slug, reference, title, category)
         values ($1, 'viewer-sim', 'SIM-555', 'x', 'other')`,
        [org],
      ),
    );
    expect(await sqlState(insert)).toBe(PERMISSION_DENIED);
  });

  it('never exposes token hashes, even to creators', async () => {
    expect(
      await sqlState(
        asApi(db, { user: creator }, (tx) =>
          tx.query('select token_hash from ngg_simulation.participant_links'),
        ),
      ),
    ).toBe(PERMISSION_DENIED);
    expect(
      await sqlState(
        asApi(db, { user: admin }, (tx) =>
          tx.query('select session_token_hash from ngg_simulation.simulation_sessions'),
        ),
      ),
    ).toBe(PERMISSION_DENIED);
  });

  it('keeps published versions immutable', async () => {
    const edit = asApi(db, { user: creator }, (tx) =>
      tx.query(`update ngg_simulation.simulation_versions set title = 'changed' where id = $1`, [
        sim.versionId,
      ]),
    );
    expect(await sqlState(edit)).toBe('NG409');
    const persona = asApi(db, { user: creator }, (tx) =>
      tx.query(
        `update ngg_simulation.character_configs set system_prompt = 'changed' where version_id = $1`,
        [sim.versionId],
      ),
    );
    expect(await sqlState(persona)).toBe('NG409');
    const retired = await asApi(db, { user: creator }, (tx) =>
      tx.query<{ status: string }>(
        `update ngg_simulation.simulation_versions set status = 'retired' where id = $1 returning status`,
        [sim.versionId],
      ),
    );
    expect(retired).toEqual([{ status: 'retired' }]);
  });

  it('lets an org admin grant creator access to an existing profile, but not org_admin', async () => {
    const newcomer = await createAuthUser(db, 'newcomer');
    await provisionProfile(db, newcomer);
    await asApi(db, { user: admin }, (tx) =>
      tx.query(`select ngg_simulation.admin_grant_membership($1, $2, 'creator')`, [org, newcomer]),
    );
    expect(
      await sqlState(
        asApi(db, { user: admin }, (tx) =>
          tx.query(`select ngg_simulation.admin_grant_membership($1, $2, 'org_admin')`, [
            org,
            newcomer,
          ]),
        ),
      ),
    ).toBe('NG403');
    expect(
      await sqlState(
        asApi(db, { user: admin }, (tx) =>
          tx.query(`select ngg_simulation.admin_grant_membership($1, $2, 'creator')`, [
            otherOrg,
            newcomer,
          ]),
        ),
      ),
    ).toBe('NG403');
  });

  it('refuses memberships for Supabase users who were never provisioned', async () => {
    const stranger = await createAuthUser(db, 'stranger');
    expect(
      await sqlState(
        asApi(db, { user: platformAdmin }, (tx) =>
          tx.query(`select ngg_simulation.admin_grant_membership($1, $2, 'creator')`, [
            org,
            stranger,
          ]),
        ),
      ),
    ).toBe('NG404');
  });

  it('lets a platform administrator provision people and organisations, with an audit trail', async () => {
    const person = await createAuthUser(db, 'person');
    const created = await asApi(
      db,
      { user: platformAdmin },
      async (tx) => {
        await tx.query(`select ngg_simulation.admin_upsert_profile($1, 'New creator', false)`, [
          person,
        ]);
        const row = one(
          await tx.query<{ id: string }>(
            `select ngg_simulation.admin_create_organization('client-c', 'Client C') as id`,
          ),
        );
        await tx.query(`select ngg_simulation.admin_grant_membership($1, $2, 'creator')`, [
          row.id,
          person,
        ]);
        return row.id;
      },
      { commit: true },
    );
    const audit = await db.query<{ action: string; actor_user_id: string }>(
      `select action, actor_user_id from ngg_simulation.audit_events
       where organization_id = $1 or target_id = $2 order by id`,
      [created, person],
    );
    expect(audit.map((row) => row.action)).toEqual([
      'profiles.insert',
      'organizations.insert',
      'organization_memberships.insert',
    ]);
    expect(new Set(audit.map((row) => row.actor_user_id))).toEqual(new Set([platformAdmin]));
  });

  it('allows only one bootstrap of a platform administrator', async () => {
    const someone = await createAuthUser(db, 'someone');
    expect(
      await sqlState(
        db.query(`select ngg_simulation.bootstrap_platform_admin($1, 'Second admin')`, [someone]),
      ),
    ).toBe('NG409');
  });

  it('keeps audit events append-only', async () => {
    const tamper = asApi(db, { user: platformAdmin }, (tx) =>
      tx.query('delete from ngg_simulation.audit_events'),
    );
    expect(await sqlState(tamper)).toBe(PERMISSION_DENIED);
    expect(await sqlState(db.query(`update ngg_simulation.audit_events set action = 'x'`))).toBe(
      'NG409',
    );
  });
});
