import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildBundle,
  buildUpgrade,
  upgradeFileName,
  upgradeMigrations,
} from '../scripts/bundle.ts';
import {
  applyAs,
  applyMigrations,
  createNggBuckets,
  fingerprint,
  migrationFiles,
  one,
  openDatabase,
  openProject,
  readSql,
  sqlState,
} from './harness';
import type { FingerprintRow, TestDatabase } from './harness';

describe('migration safety on a shared project', () => {
  let db: TestDatabase;
  let before: FingerprintRow[];

  let preflight: { kind: string; item: string; result: string }[];

  beforeAll(async () => {
    db = await openProject({ migrate: false });
    preflight = await db.query(readSql('checks', 'preflight.sql'));
    before = await fingerprint(db);
    await createNggBuckets(db);
    await applyMigrations(db);
  });

  it('passes every blocking pre-flight check and lists storage policies for review', () => {
    const blocking = preflight.filter((row) => row.kind === 'blocking');
    expect(blocking).toHaveLength(8);
    expect(blocking.filter((row) => row.result !== 'ok')).toEqual([]);
    const policies = preflight.filter((row) => row.kind === 'policy');
    expect(policies.map((row) => [row.item, row.result])).toEqual([
      ['crm_files_owner_insert', 'scoped'],
      ['crm_files_owner_read', 'scoped'],
    ]);
  });

  it('passes the post-application verification query', async () => {
    const rows = await db.query<{ item: string; result: string }>(
      readSql('checks', 'verify_applied.sql'),
    );
    expect(rows).toHaveLength(5);
    expect(rows.filter((row) => row.result !== 'ok')).toEqual([]);
  });
  afterAll(() => db.close());

  it('applies all eleven migrations as a non-superuser role, in order', async () => {
    expect(migrationFiles()).toHaveLength(11);
    const rows = await db.query<{ version: string }>(
      'select version from ngg_simulation.schema_migrations order by version',
    );
    expect(rows.map((row) => row.version)).toEqual(
      migrationFiles().map((file) => file.slice(0, 14)),
    );
    const [migrator] = await db.query<{ rolsuper: boolean }>(
      `select rolsuper from pg_roles where rolname = 'migrator'`,
    );
    expect(migrator?.rolsuper).toBe(false);
  });

  it("leaves every other application's catalog objects exactly as they were", async () => {
    const after = await fingerprint(db);
    // Buckets are created in the Dashboard before the migrations; they are excluded by id.
    expect(after).toEqual(before);
  });

  it('supports the documented first-administrator procedure in the SQL editor', async () => {
    const admin = one(
      await db.query<{ id: string }>(
        `insert into auth.users (id, email) values (gen_random_uuid(), 'admin@example.test') returning id`,
      ),
    ).id;
    const creator = one(
      await db.query<{ id: string }>(
        `insert into auth.users (id, email) values (gen_random_uuid(), 'creator@example.test') returning id`,
      ),
    ).id;
    // Exactly the statements in docs/SUPABASE_INTEGRATION.md, step 8, as the migration owner.
    await applyAs(
      db,
      'migrator',
      `select ngg_simulation.bootstrap_platform_admin('${admin}', 'Display name');`,
    );
    await applyAs(
      db,
      'migrator',
      `select set_config('ngg_simulation.actor_user_id', '${admin}', true);
       select ngg_simulation.admin_create_organization('ngg', 'NGG', 'ngg');
       select ngg_simulation.admin_upsert_profile('${creator}', 'Display name', false);
       select ngg_simulation.admin_grant_membership(
         (select id from ngg_simulation.organizations where slug = 'ngg'), '${creator}', 'creator');`,
    );
    const rows = await db.query<{ role: string }>(
      `select role from ngg_simulation.organization_memberships where user_id = $1`,
      [creator],
    );
    expect(rows).toEqual([{ role: 'creator' }]);
    expect(
      await sqlState(
        applyAs(
          db,
          'migrator',
          `select ngg_simulation.bootstrap_platform_admin('${creator}', 'x');`,
        ),
      ),
    ).toBe('NG409');
    // Leave the shared fixture as it was for the fingerprint comparison.
    await db.exec(`delete from auth.users where id in ('${admin}', '${creator}')`);
  });

  it('ignores temporary objects that any connection can create at any time', async () => {
    const before = await fingerprint(db);
    await db.exec('begin');
    await db.exec(
      `create temporary table scratch (id int);
       create function pg_temp.scratch_fn() returns int language sql as 'select 1';`,
    );
    const during = await fingerprint(db);
    await db.exec('rollback');
    expect(during).toEqual(before);
  });

  it('refuses to run a second time', async () => {
    const first = readSql('migrations', one(migrationFiles()));
    expect(await sqlState(applyAs(db, 'migrator', first))).toBe('P0001');
  });

  it('enables RLS on every table in the schema', async () => {
    const rows = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'ngg_simulation' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows).toEqual([]);
  });

  it('grants nothing in the schema to PUBLIC, anon or service_role', async () => {
    for (const role of ['public', 'anon', 'service_role']) {
      const tables = await db.query(
        `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace,
           lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
         where n.nspname = 'ngg_simulation' and a.grantee = coalesce(to_regrole($1), 0)`,
        [role === 'public' ? null : role],
      );
      expect(tables, `table privileges for ${role}`).toEqual([]);
      const functions = await db.query(
        `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
           lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         where n.nspname = 'ngg_simulation' and a.grantee = coalesce(to_regrole($1), 0)`,
        [role === 'public' ? null : role],
      );
      expect(functions, `function privileges for ${role}`).toEqual([]);
    }
  });

  it('grants authenticated only schema usage and the one storage access function', async () => {
    const tables = await db.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'ngg_simulation' and has_table_privilege('authenticated', c.oid, 'select,insert,update,delete')`,
    );
    expect(tables).toEqual([]);
    const functions = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
         lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       where n.nspname = 'ngg_simulation' and a.grantee = 'authenticated'::regrole`,
    );
    expect(functions.map((row) => row.proname)).toEqual(['storage_object_access']);
  });

  it('pins search_path on every function in the schema', async () => {
    const rows = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'ngg_simulation'
         and not coalesce(p.proconfig @> array['search_path=""'], false)`,
    );
    expect(rows).toEqual([]);
  });

  it('creates a least-privilege API role that cannot log in until an administrator enables it', async () => {
    const [role] = await db.query<Record<string, unknown>>(
      `select rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls, rolconnlimit
       from pg_roles where rolname = 'ngg_simulation_api'`,
    );
    expect(role).toEqual({
      rolsuper: false,
      rolinherit: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolcanlogin: false,
      rolreplication: false,
      rolbypassrls: false,
      rolconnlimit: 10,
    });
    const memberships = await db.query(
      `select 1 from pg_auth_members where member = 'ngg_simulation_api'::regrole`,
    );
    expect(memberships).toEqual([]);
  });

  it('gives the API role no privileges outside its schema', async () => {
    const rows = await db.query(
      `select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname not in ('ngg_simulation', 'pg_catalog', 'information_schema')
         and c.relkind in ('r', 'v', 'm', 'p', 'S')
         and has_table_privilege('ngg_simulation_api', c.oid, 'select,insert,update,delete')`,
    );
    expect(rows).toEqual([]);
    const schemas = await db.query<{ nspname: string }>(
      `select nspname from pg_namespace
       where has_schema_privilege('ngg_simulation_api', oid, 'usage')
         and nspname not in ('pg_catalog', 'information_schema') and nspname not like 'pg\\_%'`,
    );
    expect(schemas.map((row) => row.nspname).sort()).toEqual(['ngg_simulation', 'public']);
  });

  it('keeps every NGG policy on storage.objects scoped to the NGG buckets and permissive', async () => {
    const rows = await db.query<{
      policyname: string;
      permissive: string;
      roles: string;
      expr: string;
    }>(
      `select policyname, permissive, roles::text as roles, coalesce(qual, '') || coalesce(with_check, '') as expr
       from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'ngg%'`,
    );
    expect(rows.map((row) => row.policyname).sort()).toEqual([
      'ngg_simulation_objects_delete',
      'ngg_simulation_objects_insert',
      'ngg_simulation_objects_select',
    ]);
    for (const row of rows) {
      expect(row.permissive).toBe('PERMISSIVE');
      expect(row.roles).toBe('{authenticated}');
      expect(row.expr).toContain('ngg-simulation-knowledge');
      expect(row.expr).toContain('ngg-simulation-assets');
    }
  });
});

describe('enabling the API role', () => {
  it('enables the API role with a generated password that is not in the script text', async () => {
    const script = readSql('manual', 'enable_api_role.sql');
    const db = await openProject();
    await db.exec('set role migrator');
    try {
      // The SQL Editor runs the whole script; here the function and the query run separately.
      const split = script.lastIndexOf('select pg_temp.');
      await db.exec(script.slice(0, split));
      const rows = await db.query<{ ngg_simulation_api_password: string }>(
        script.slice(split).trim().replace(/;$/, ''),
      );
      const password = one(rows).ngg_simulation_api_password;
      expect(password).toMatch(/^[0-9a-f]{64}$/);
      expect(script).not.toContain(password);
    } finally {
      await db.exec('reset role');
    }
    const [role] = await db.query<{ rolcanlogin: boolean }>(
      `select rolcanlogin from pg_roles where rolname = 'ngg_simulation_api'`,
    );
    expect(role?.rolcanlogin).toBe(true);
    await db.close();
  });
});

describe('storage migration preconditions', () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await openProject({ migrate: false });
  });
  afterAll(() => db.close());

  it('stops before creating storage policies when the buckets were not created first', async () => {
    const files = migrationFiles();
    for (const file of files.slice(0, 4)) {
      await applyAs(db, 'migrator', readSql('migrations', file));
    }
    expect(await sqlState(applyAs(db, 'migrator', readSql('migrations', files.at(-1) ?? '')))).toBe(
      'P0001',
    );
    const policies = await db.query(
      `select 1 from pg_policies where schemaname = 'storage' and policyname like 'ngg%'`,
    );
    expect(policies).toEqual([]);
  });

  it('stops when a bucket is public', async () => {
    await createNggBuckets(db);
    await db.exec(`update storage.buckets set public = true where id = 'ngg-simulation-assets'`);
    expect(
      await sqlState(applyAs(db, 'migrator', readSql('migrations', migrationFiles().at(-1) ?? ''))),
    ).toBe('P0001');
  });
});

describe('rollback', () => {
  let db: TestDatabase;
  let before: FingerprintRow[];

  beforeAll(async () => {
    db = await openDatabase();
    await db.exec(readSql('tests', 'fixtures', 'supabase-stub.sql'));
    await applyAs(db, 'migrator', readSql('tests', 'fixtures', 'other-app.sql'));
    before = await fingerprint(db);
    await createNggBuckets(db);
    await applyMigrations(db);
    await applyAs(
      db,
      'migrator',
      readSql('optional', 'ngg_simulation_storage_isolation_guard.sql'),
    );
  });
  afterAll(() => db.close());

  it('removes every NGG object and restores the original catalog', async () => {
    // Dashboard step: buckets are emptied and deleted through Storage, not by the script.
    await db.exec(
      `delete from storage.buckets where id in ('ngg-simulation-knowledge', 'ngg-simulation-assets')`,
    );
    await applyAs(db, 'migrator', readSql('rollback', 'ngg_simulation_rollback.sql'));

    expect(await db.query(`select 1 from pg_namespace where nspname = 'ngg_simulation'`)).toEqual(
      [],
    );
    expect(await db.query(`select 1 from pg_roles where rolname like 'ngg\\_simulation%'`)).toEqual(
      [],
    );
    expect(
      await db.query(`select 1 from pg_policies where policyname like 'ngg\\_simulation%'`),
    ).toEqual([]);
    expect(await fingerprint(db)).toEqual(before);
  });

  it("keeps the other application's users and storage working afterwards", async () => {
    const [row] = await db.query<{ n: string }>('select count(*) as n from auth.users');
    expect(Number(row?.n)).toBeGreaterThanOrEqual(0);
    await db.exec('begin; set local role authenticated');
    await db.query(`select count(*) from storage.objects`);
    await db.exec('rollback');
  });
});

describe('single-transaction bundle', () => {
  it('is committed and identical to the migrations (regenerate with npm run db:bundle)', () => {
    expect(readSql('bundle', 'ngg_simulation_apply.sql')).toBe(buildBundle());
    expect(upgradeMigrations()).toEqual([
      '20261127120000_ngg_simulation_builder.sql',
      '20261128120000_ngg_simulation_knowledge.sql',
      '20261129120000_ngg_simulation_roleplay.sql',
      '20261130120000_ngg_simulation_evaluation.sql',
      '20261201120000_ngg_simulation_workshops.sql',
      '20261202120000_ngg_simulation_access.sql',
    ]);
    for (const migration of upgradeMigrations()) {
      expect(readSql('bundle', upgradeFileName(migration))).toBe(buildUpgrade(migration));
    }
  });

  it('upgrades a project that has the baseline, leaving other applications untouched', async () => {
    const db = await openProject({ migrate: false });
    try {
      const before = await fingerprint(db);
      await createNggBuckets(db);
      for (const file of migrationFiles().filter((f) => !upgradeMigrations().includes(f))) {
        await applyAs(db, 'migrator', readSql('migrations', file));
      }
      // Each later migration has its own upgrade file, applied in order.
      for (const migration of upgradeMigrations()) {
        await db.exec('set role migrator');
        await db.exec(buildUpgrade(migration));
        await db.exec('reset role');
      }
      const rows = await db.query<{ item: string; result: string }>(
        readSql('checks', 'verify_applied.sql'),
      );
      expect(rows.filter((row) => row.result !== 'ok')).toEqual([]);
      expect(await fingerprint(db)).toEqual(before);
      // A second run is refused by the guard and changes nothing.
      for (const migration of upgradeMigrations()) {
        await db.exec('set role migrator');
        expect(await sqlState(db.exec(buildUpgrade(migration)))).toBe('P0001');
        await db.exec('rollback');
        await db.exec('reset role');
      }
    } finally {
      await db.close();
    }
  });

  it('applies cleanly and leaves nothing behind when any statement fails', async () => {
    const db = await openProject({ migrate: false });
    try {
      const bundle = buildBundle();
      // Without the Dashboard buckets the last migration's guard fails: everything rolls back.
      await db.exec('set role migrator');
      expect(await sqlState(db.exec(bundle))).toBe('P0001');
      await db.exec('rollback');
      await db.exec('reset role');
      expect(await db.query(`select 1 from pg_namespace where nspname = 'ngg_simulation'`)).toEqual(
        [],
      );
      expect(await db.query(`select 1 from pg_roles where rolname = 'ngg_simulation_api'`)).toEqual(
        [],
      );

      await createNggBuckets(db);
      await db.exec('set role migrator');
      await db.exec(bundle);
      await db.exec('reset role');
      const rows = await db.query('select version from ngg_simulation.schema_migrations');
      expect(rows).toHaveLength(11);
    } finally {
      await db.close();
    }
  });
});
