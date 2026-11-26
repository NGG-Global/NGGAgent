import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

/**
 * Test harness for the ngg_simulation migrations.
 *
 * By default each test file gets an in-process PostgreSQL (PGlite). Set
 * NGG_TEST_DATABASE_URL to a superuser connection string to run the same tests against a
 * real PostgreSQL server; each file then creates and drops its own database.
 */

const here = dirname(fileURLToPath(import.meta.url));
export const SUPABASE_DIR = join(here, '..');

export type Row = Record<string, unknown>;

export interface Sql {
  query<T extends Row = Row>(text: string, params?: readonly unknown[]): Promise<T[]>;
  exec(text: string): Promise<void>;
}

export interface TestDatabase extends Sql {
  readonly kind: 'pglite' | 'postgres';
  close(): Promise<void>;
}

export function readSql(...parts: string[]): string {
  return readFileSync(join(SUPABASE_DIR, ...parts), 'utf8');
}

export function migrationFiles(): string[] {
  return readdirSync(join(SUPABASE_DIR, 'migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
}

export async function openDatabase(): Promise<TestDatabase> {
  const url = process.env.NGG_TEST_DATABASE_URL;
  if (!url) {
    const db = new PGlite();
    return {
      kind: 'pglite',
      async query<T extends Row>(text: string, params: readonly unknown[] = []) {
        return (await db.query<T>(text, [...params])).rows;
      },
      async exec(text: string) {
        await db.exec(text);
      },
      close: () => db.close(),
    };
  }

  const name = `ngg_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`create database ${name}`);
  const target = new URL(url);
  target.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: target.toString() });
  await client.connect();
  return {
    kind: 'postgres',
    async query<T extends Row>(text: string, params: readonly unknown[] = []) {
      return (await client.query(text, [...params])).rows as T[];
    },
    async exec(text: string) {
      await client.query(text);
    },
    async close() {
      await client.end();
      await admin.query(`drop database ${name} with (force)`);
      // Roles are cluster-wide; remove the ones this file created.
      await admin.query('drop role if exists ngg_simulation_api');
      await admin.query('drop role if exists crm_service');
      await admin.end();
    },
  };
}

/** Runs a script as the given role in one transaction (like applying a migration). */
export async function applyAs(db: Sql, role: string, sql: string): Promise<void> {
  await db.exec('begin');
  try {
    await db.exec(`set local role ${role}`);
    await db.exec(sql);
    await db.exec('commit');
  } catch (error) {
    await db.exec('rollback');
    throw error;
  }
}

/** The Dashboard step: create the two private NGG buckets with their limits. */
export async function createNggBuckets(db: Sql): Promise<void> {
  await db.exec(`
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
      ('ngg-simulation-knowledge', 'ngg-simulation-knowledge', false, 10485760,
       array['application/pdf', 'text/plain', 'text/markdown',
             'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
      ('ngg-simulation-assets', 'ngg-simulation-assets', false, 5242880,
       array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
  `);
}

export async function applyMigrations(db: Sql): Promise<void> {
  for (const file of migrationFiles()) {
    await applyAs(db, 'migrator', readSql('migrations', file));
  }
}

/** A Supabase-like project with another application already installed and NGG migrated. */
export async function openProject(options: { migrate?: boolean } = {}): Promise<TestDatabase> {
  const db = await openDatabase();
  await db.exec(readSql('tests', 'fixtures', 'supabase-stub.sql'));
  await applyAs(db, 'migrator', readSql('tests', 'fixtures', 'other-app.sql'));
  if (options.migrate !== false) {
    await createNggBuckets(db);
    await applyMigrations(db);
  }
  return db;
}

export type FingerprintRow = { category: string; items: number; fingerprint: string };

export async function fingerprint(db: Sql): Promise<FingerprintRow[]> {
  const rows = await db.query<FingerprintRow>(readSql('checks', 'catalog_fingerprint.sql'));
  return rows.map((row) => ({ ...row, items: Number(row.items) }));
}

// ---------------------------------------------------------------------------
// Acting as the different parties
// ---------------------------------------------------------------------------

export type Actor =
  'none' | { user: string } | { participant: { sessionId: string; tokenHash: string } };

export interface ApiTransaction extends Sql {
  /** Result row of begin_user_request / begin_participant_request, if an actor was set. */
  readonly begin: Row | undefined;
}

/**
 * Runs `fn` as the API role with the given actor, exactly as the Worker does: one
 * transaction, the request entry point first. Rolled back unless `commit` is set.
 */
export async function asApi<T>(
  db: Sql,
  actor: Actor,
  fn: (tx: ApiTransaction) => Promise<T>,
  options: { commit?: boolean } = {},
): Promise<T> {
  await db.exec('begin');
  try {
    await db.exec('set local role ngg_simulation_api');
    let begin: Row | undefined;
    if (actor !== 'none' && 'user' in actor) {
      [begin] = await db.query('select * from ngg_simulation.begin_user_request($1)', [actor.user]);
    } else if (actor !== 'none') {
      [begin] = await db.query(
        `select * from ngg_simulation.begin_participant_request($1, decode($2, 'hex'))`,
        [actor.participant.sessionId, actor.participant.tokenHash],
      );
    }
    const result = await fn({ query: db.query.bind(db), exec: db.exec.bind(db), begin });
    await db.exec(options.commit ? 'commit' : 'rollback');
    return result;
  } catch (error) {
    await db.exec('rollback');
    throw error;
  }
}

/** Runs `fn` as a Supabase Data API role, with JWT claims as Supabase sets them. */
export async function asSupabase<T>(
  db: Sql,
  role: 'anon' | 'authenticated' | 'service_role',
  sub: string | null,
  fn: (tx: Sql) => Promise<T>,
): Promise<T> {
  await db.exec('begin');
  try {
    await db.exec(`set local role ${role}`);
    const claims = JSON.stringify(sub ? { sub, role } : { role });
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    const result = await fn(db);
    await db.exec('rollback');
    return result;
  } catch (error) {
    await db.exec('rollback');
    throw error;
  }
}

/** Runs `fn` as an arbitrary role (rolled back). */
export async function asRole<T>(db: Sql, role: string, fn: (tx: Sql) => Promise<T>): Promise<T> {
  await db.exec('begin');
  try {
    await db.exec(`set local role ${role}`);
    const result = await fn(db);
    await db.exec('rollback');
    return result;
  } catch (error) {
    await db.exec('rollback');
    throw error;
  }
}

/** Resolves to the SQLSTATE of the rejection, or 'no error'. */
export async function sqlState(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'no error';
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : `non-sql error: ${String(error)}`;
  }
}

/** The single expected row of a result, failing loudly if it is missing. */
export function one<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error('expected one row, got none');
  return row;
}

export const PERMISSION_DENIED = '42501';
export const RLS_VIOLATION = '42501';

// ---------------------------------------------------------------------------
// Seed data (written as the superuser test connection, which bypasses RLS)
// ---------------------------------------------------------------------------

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: createHash('sha256').update(token).digest('hex') };
}

let counter = 0;
export async function createAuthUser(db: Sql, label = 'user'): Promise<string> {
  counter += 1;
  const row = one(
    await db.query<{ id: string }>(
      'insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id',
      [`${label}-${counter}-${randomBytes(3).toString('hex')}@example.test`],
    ),
  );
  return row.id;
}

export async function provisionProfile(
  db: Sql,
  userId: string,
  options: { platformAdmin?: boolean; status?: 'active' | 'suspended' } = {},
): Promise<void> {
  await db.query(
    `insert into ngg_simulation.profiles (user_id, display_name, is_platform_admin, status)
     values ($1, 'Test person', $2, $3)`,
    [userId, options.platformAdmin ?? false, options.status ?? 'active'],
  );
}

export async function createOrg(db: Sql, slug: string): Promise<string> {
  const row = one(
    await db.query<{ id: string }>(
      `insert into ngg_simulation.organizations (slug, name) values ($1, $1) returning id`,
      [slug],
    ),
  );
  return row.id;
}

export async function addMember(
  db: Sql,
  orgId: string,
  userId: string,
  role: 'org_admin' | 'creator' | 'viewer',
): Promise<void> {
  await db.query(
    `insert into ngg_simulation.organization_memberships (organization_id, user_id, role) values ($1, $2, $3)`,
    [orgId, userId, role],
  );
}

/** A user with an active profile and one membership. */
export async function createMember(
  db: Sql,
  orgId: string,
  role: 'org_admin' | 'creator' | 'viewer',
): Promise<string> {
  const userId = await createAuthUser(db, role);
  await provisionProfile(db, userId);
  await addMember(db, orgId, userId, role);
  return userId;
}

export const HIDDEN_MOTIVATION = 'HIDDEN-MOTIVATION-CANARY';
export const SYSTEM_PROMPT = 'SYSTEM-PROMPT-CANARY';
export const EVALUATOR_INSTRUCTIONS = 'EVALUATOR-INSTRUCTIONS-CANARY';

export interface PublishedSimulation {
  simulationId: string;
  versionId: string;
}

export async function createPublishedSimulation(
  db: Sql,
  orgId: string,
  slug: string,
  options: { maxTurns?: number } = {},
): Promise<PublishedSimulation> {
  const sim = one(
    await db.query<{ id: string }>(
      `insert into ngg_simulation.simulations (organization_id, slug, reference, title, category)
     values ($1, $2, 'SIM-' || lpad((floor(random() * 900) + 100)::int::text, 3, '0'), 'Fictional feedback talk', 'managerial-feedback')
     returning id`,
      [orgId, slug],
    ),
  );
  const version = one(
    await db.query<{ id: string }>(
      `insert into ngg_simulation.simulation_versions
       (organization_id, simulation_id, version, title, summary, estimated_minutes, max_turns, learner_brief)
     values ($1, $2, 1, 'Fictional feedback talk', 'A fictional scenario.', 10, $3,
       jsonb_build_object('learnerRole', 'Team lead', 'objectives', jsonb_build_array('Listen'),
                          'character', jsonb_build_object('name', 'Dana', 'role', 'Engineer')))
     returning id`,
      [orgId, sim.id, options.maxTurns ?? 8],
    ),
  );
  const versionId = version.id;
  await db.query(
    `insert into ngg_simulation.character_configs
       (version_id, organization_id, name, role_title, opening_line, hidden_persona, system_prompt)
     values ($1, $2, 'Dana', 'Engineer', 'Hello, you wanted to talk?',
             jsonb_build_object('hiddenMotivation', $3::text), $4)`,
    [versionId, orgId, HIDDEN_MOTIVATION, SYSTEM_PROMPT],
  );
  await db.query(
    `insert into ngg_simulation.behavioral_rules (version_id, organization_id, position, kind, rule_text)
     values ($1, $2, 1, 'constraint', 'Stay in character.')`,
    [versionId, orgId],
  );
  await db.query(
    `insert into ngg_simulation.evaluation_rubrics (version_id, organization_id, criteria, passing_score, evaluator_instructions)
     values ($1, $2, '[{"id":"listening","label":"Listening","description":"Hidden rubric text","weight":2}]', 70, $3)`,
    [versionId, orgId, EVALUATOR_INSTRUCTIONS],
  );
  await db.query(
    `update ngg_simulation.simulation_versions set status = 'published' where id = $1`,
    [versionId],
  );
  return { simulationId: sim.id, versionId };
}

export async function createLink(
  db: Sql,
  orgId: string,
  sim: PublishedSimulation,
  options: { maxSessions?: number; expiresInMinutes?: number; workshopId?: string } = {},
): Promise<{ linkId: string; token: string; hash: string }> {
  const { token, hash } = newToken();
  const link = one(
    await db.query<{ id: string }>(
      `insert into ngg_simulation.participant_links
       (organization_id, simulation_id, version_id, workshop_id, token_hash, expires_at, max_sessions)
     values ($1, $2, $3, $4, decode($5, 'hex'), now() + make_interval(mins => $6), $7)
     returning id`,
      [
        orgId,
        sim.simulationId,
        sim.versionId,
        options.workshopId ?? null,
        hash,
        options.expiresInMinutes ?? 60,
        options.maxSessions ?? 50,
      ],
    ),
  );
  return { linkId: link.id, token, hash };
}

export interface StartedSession {
  status: string;
  sessionId: string;
  tokenHash: string;
}

/** Redeems a link anonymously through the API role, as the Worker does. */
export async function startSession(db: Sql, linkHash: string): Promise<StartedSession> {
  const session = newToken();
  return asApi(
    db,
    'none',
    async (tx) => {
      const row = one(
        await tx.query<{ status: string; session_id: string }>(
          `select * from ngg_simulation.start_session(decode($1, 'hex'), decode($2, 'hex'), 'Participant A')`,
          [linkHash, session.hash],
        ),
      );
      return { status: row.status, sessionId: row.session_id, tokenHash: session.hash };
    },
    { commit: true },
  );
}

export function participant(session: StartedSession): Actor {
  return { participant: { sessionId: session.sessionId, tokenHash: session.tokenHash } };
}
