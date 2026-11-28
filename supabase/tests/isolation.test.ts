import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PERMISSION_DENIED,
  asApi,
  asRole,
  asSupabase,
  createAuthUser,
  createMember,
  createOrg,
  createPublishedSimulation,
  openProject,
  provisionProfile,
  sqlState,
} from './harness';
import type { TestDatabase } from './harness';

const NGG_TABLES = [
  'profiles',
  'organizations',
  'organization_memberships',
  'simulations',
  'simulation_versions',
  'character_configs',
  'behavioral_rules',
  'evaluation_rubrics',
  'knowledge_bases',
  'knowledge_documents',
  'participant_links',
  'workshops',
  'simulation_sessions',
  'conversation_messages',
  'evaluation_results',
  'evaluation_reviews',
  'workshop_admissions',
  'organization_branding',
  'ai_provider_configs',
  'quota_counters',
  'usage_events',
  'audit_events',
];

describe('cross-application access', () => {
  let db: TestDatabase;
  let crmUser: string;
  let creator: string;

  beforeAll(async () => {
    db = await openProject();
    const org = await createOrg(db, 'client-a');
    creator = await createMember(db, org, 'creator');
    await createPublishedSimulation(db, org, 'feedback-talk');
    crmUser = await createAuthUser(db, 'crm');
    await db.query(
      `insert into public.crm_notes (owner_id, body) values ($1, 'private CRM note')`,
      [crmUser],
    );
  });
  afterAll(() => db.close());

  it.each(['anon', 'authenticated', 'service_role'] as const)(
    'denies the Supabase %s role every NGG table, even with a valid user identity',
    async (role) => {
      for (const table of NGG_TABLES) {
        const state = await sqlState(
          asSupabase(db, role, creator, (tx) => tx.query(`select * from ngg_simulation.${table}`)),
        );
        expect(state, `${role} reading ${table}`).toBe(PERMISSION_DENIED);
      }
    },
  );

  it('denies the Supabase roles the NGG runtime and administration functions', async () => {
    for (const call of [
      `select ngg_simulation.begin_user_request('${creator}')`,
      `select * from ngg_simulation.preview_link(decode(repeat('00', 32), 'hex'))`,
      `select ngg_simulation.apply_retention()`,
      `select ngg_simulation.bootstrap_platform_admin('${creator}', 'x')`,
    ]) {
      for (const role of ['anon', 'authenticated', 'service_role'] as const) {
        expect(await sqlState(asSupabase(db, role, creator, (tx) => tx.query(call)))).toBe(
          PERMISSION_DENIED,
        );
      }
    }
  });

  it("denies another application's backend role", async () => {
    expect(
      await sqlState(
        asRole(db, 'crm_service', (tx) => tx.query('select * from ngg_simulation.simulations')),
      ),
    ).toBe(PERMISSION_DENIED);
  });

  it("gives the NGG API role no access to other applications' data, auth or storage", async () => {
    for (const statement of [
      'select * from public.crm_notes',
      `insert into public.crm_notes (owner_id, body) values ('${crmUser}', 'x')`,
      'select * from auth.users',
      'select * from storage.objects',
      'select * from storage.buckets',
    ]) {
      expect(
        await sqlState(asApi(db, { user: creator }, (tx) => tx.query(statement))),
        statement,
      ).toBe(PERMISSION_DENIED);
    }
  });

  it("keeps the other application's own access unchanged", async () => {
    const own = await asSupabase(db, 'authenticated', crmUser, (tx) =>
      tx.query<{ body: string }>('select body from public.crm_notes'),
    );
    expect(own.map((row) => row.body)).toEqual(['private CRM note']);
    const stranger = await asSupabase(db, 'authenticated', creator, (tx) =>
      tx.query('select body from public.crm_notes'),
    );
    expect(stranger).toEqual([]);
  });

  it('lets other applications delete their users even when the user has NGG data', async () => {
    const shared = await createAuthUser(db, 'shared');
    await provisionProfile(db, shared);
    await db.query(`delete from auth.users where id = $1`, [shared]);
    const left = await db.query(`select 1 from ngg_simulation.profiles where user_id = $1`, [
      shared,
    ]);
    expect(left).toEqual([]);
    const audit = await db.query(
      `select action from ngg_simulation.audit_events where target_id = $1 order by id`,
      [shared],
    );
    expect(audit.map((row) => row.action)).toEqual(['profiles.insert', 'profiles.delete']);
  });
});

describe('authenticated users without application access', () => {
  let db: TestDatabase;
  let outsider: string;
  let suspended: string;
  let profileOnly: string;
  let org: string;

  beforeAll(async () => {
    db = await openProject();
    org = await createOrg(db, 'client-a');
    await createMember(db, org, 'org_admin');
    await createPublishedSimulation(db, org, 'feedback-talk');
    outsider = await createAuthUser(db, 'outsider');
    suspended = await createAuthUser(db, 'suspended');
    await provisionProfile(db, suspended, { status: 'suspended' });
    await db.query(
      `insert into ngg_simulation.organization_memberships (organization_id, user_id, role) values ($1, $2, 'org_admin')`,
      [org, suspended],
    );
    profileOnly = await createAuthUser(db, 'profile-only');
    await provisionProfile(db, profileOnly);
  });
  afterAll(() => db.close());

  it('reports an existing Supabase user without a profile as having no access', async () => {
    const begin = await asApi(db, { user: outsider }, async (tx) => tx.begin);
    expect(begin?.status).toBe('no_access');
  });

  it('shows such a user nothing and lets them write nothing', async () => {
    for (const user of [outsider, suspended, profileOnly]) {
      for (const table of ['organizations', 'simulations', 'simulation_versions', 'profiles']) {
        const rows = await asApi(db, { user }, (tx) =>
          tx.query(
            `select * from ngg_simulation.${table} ${table === 'profiles' ? 'where user_id <> $1' : 'where $1::uuid is not null'}`,
            [user],
          ),
        );
        expect(rows, `${table} for ${user}`).toEqual([]);
      }
      const insert = asApi(db, { user }, (tx) =>
        tx.query(
          `insert into ngg_simulation.simulations (organization_id, slug, reference, title, category)
           values ($1, 'x-sim', 'SIM-999', 'x', 'other')`,
          [org],
        ),
      );
      expect(await sqlState(insert)).toBe(PERMISSION_DENIED);
    }
  });

  it('treats a suspended profile as suspended, even with an org_admin membership', async () => {
    const begin = await asApi(db, { user: suspended }, async (tx) => tx.begin);
    expect(begin?.status).toBe('suspended');
  });

  it('lets a profile without memberships see only its own profile', async () => {
    const rows = await asApi(db, { user: profileOnly }, (tx) =>
      tx.query<{ user_id: string }>('select user_id from ngg_simulation.profiles'),
    );
    expect(rows.map((row) => row.user_id)).toEqual([profileOnly]);
  });

  it('cannot use administration functions', async () => {
    for (const call of [
      `select ngg_simulation.admin_upsert_profile('${outsider}', 'Me', true)`,
      `select ngg_simulation.admin_create_organization('mine', 'Mine')`,
      `select ngg_simulation.admin_grant_membership('${org}', '${profileOnly}', 'creator')`,
      `select ngg_simulation.capacity_status()`,
    ]) {
      for (const user of [outsider, profileOnly]) {
        expect(await sqlState(asApi(db, { user }, (tx) => tx.query(call))), call).toBe('NG403');
      }
    }
  });

  it('cannot bootstrap a platform administrator through the API role', async () => {
    expect(
      await sqlState(
        asApi(db, { user: outsider }, (tx) =>
          tx.query(`select ngg_simulation.bootstrap_platform_admin($1, 'Me')`, [outsider]),
        ),
      ),
    ).toBe(PERMISSION_DENIED);
  });
});
