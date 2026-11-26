import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  RLS_VIOLATION,
  applyAs,
  asApi,
  asSupabase,
  createAuthUser,
  createMember,
  createOrg,
  one,
  openProject,
  readSql,
  sqlState,
} from './harness';
import type { Sql, TestDatabase } from './harness';

const KNOWLEDGE = 'ngg-simulation-knowledge';
const ASSETS = 'ngg-simulation-assets';

async function registerDocument(db: Sql, user: string, org: string, kb: string): Promise<string> {
  const rows = await asApi(
    db,
    { user },
    (tx) =>
      tx.query<{ storage_path: string }>(
        `insert into ngg_simulation.knowledge_documents
           (organization_id, knowledge_base_id, display_name, file_name, mime_type, size_bytes)
         values ($1, $2, 'Policy', 'policy.pdf', 'application/pdf', 1200) returning storage_path`,
        [org, kb],
      ),
    { commit: true },
  );
  return one(rows).storage_path;
}

/** Inserts an object the way the Storage API does: as the signed-in user's role. */
function upload(db: Sql, user: string | null, bucket: string, name: string) {
  return asSupabase(db, user ? 'authenticated' : 'anon', user, (tx) =>
    tx.query(`insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)`, [
      bucket,
      name,
      user,
    ]),
  );
}

function visibleNames(db: Sql, user: string | null, bucket: string) {
  return asSupabase(db, user ? 'authenticated' : 'anon', user, (tx) =>
    tx
      .query<{ name: string }>(
        `select name from storage.objects where bucket_id = $1 order by name`,
        [bucket],
      )
      .then((rows) => rows.map((row) => row.name)),
  );
}

describe('storage isolation and private documents', () => {
  let db: TestDatabase;
  let orgA: string;
  let orgB: string;
  let creatorA: string;
  let viewerA: string;
  let creatorB: string;
  let crmUser: string;
  let kbA: string;
  let docPath: string;
  let crmObject: string;

  beforeAll(async () => {
    db = await openProject();
    orgA = await createOrg(db, 'client-a');
    orgB = await createOrg(db, 'client-b');
    creatorA = await createMember(db, orgA, 'creator');
    viewerA = await createMember(db, orgA, 'viewer');
    creatorB = await createMember(db, orgB, 'creator');
    crmUser = await createAuthUser(db, 'crm');
    [{ id: kbA }] = (await db.query<{ id: string }>(
      `insert into ngg_simulation.knowledge_bases (organization_id, name) values ($1, 'KB') returning id`,
      [orgA],
    )) as [{ id: string }];
    docPath = await registerDocument(db, creatorA, orgA, kbA);
    crmObject = `${crmUser}/contract.pdf`;
    await db.query(
      `insert into storage.objects (bucket_id, name, owner) values ('crm-files', $1, $2)`,
      [crmObject, crmUser],
    );
  });
  afterAll(() => db.close());

  it('accepts an upload only at a path registered for upload in the uploader’s organisation', async () => {
    expect(await sqlState(upload(db, creatorA, KNOWLEDGE, docPath))).toBe('no error');
    const unregistered = `${orgA}/${kbA}/00000000-0000-4000-8000-000000000000/other.pdf`;
    expect(await sqlState(upload(db, creatorA, KNOWLEDGE, unregistered))).toBe(RLS_VIOLATION);
    expect(await sqlState(upload(db, creatorB, KNOWLEDGE, docPath))).toBe(RLS_VIOLATION);
    expect(await sqlState(upload(db, viewerA, KNOWLEDGE, docPath))).toBe(RLS_VIOLATION);
    expect(await sqlState(upload(db, crmUser, KNOWLEDGE, docPath))).toBe(RLS_VIOLATION);
    expect(await sqlState(upload(db, null, KNOWLEDGE, docPath))).toBe(PERMISSION_OR_RLS);
  });

  it('shows private documents to the organisation’s editors only', async () => {
    await db.query(`insert into storage.objects (bucket_id, name) values ($1, $2)`, [
      KNOWLEDGE,
      docPath,
    ]);
    expect(await visibleNames(db, creatorA, KNOWLEDGE)).toEqual([docPath]);
    expect(await visibleNames(db, viewerA, KNOWLEDGE)).toEqual([]);
    expect(await visibleNames(db, creatorB, KNOWLEDGE)).toEqual([]);
    expect(await visibleNames(db, crmUser, KNOWLEDGE)).toEqual([]);
    expect(await visibleNames(db, null, KNOWLEDGE)).toEqual([]);
  });

  it('shows document metadata to editors of the organisation only', async () => {
    for (const user of [viewerA, creatorB, crmUser]) {
      const rows = await asApi(db, { user }, (tx) =>
        tx.query('select display_name from ngg_simulation.knowledge_documents'),
      );
      expect(rows).toEqual([]);
    }
  });

  it('refuses overwrites and moves', async () => {
    const moved = await asSupabase(db, 'authenticated', creatorA, (tx) =>
      tx.query(`update storage.objects set name = name || '.x' where bucket_id = $1 returning id`, [
        KNOWLEDGE,
      ]),
    );
    expect(moved).toEqual([]);
  });

  it('lets editors delete their organisation’s objects and nobody else', async () => {
    for (const user of [viewerA, creatorB, crmUser]) {
      const deleted = await asSupabase(db, 'authenticated', user, (tx) =>
        tx.query(`delete from storage.objects where bucket_id = $1 returning id`, [KNOWLEDGE]),
      );
      expect(deleted).toEqual([]);
    }
    const own = await asSupabase(db, 'authenticated', creatorA, (tx) =>
      tx.query(`delete from storage.objects where bucket_id = $1 returning id`, [KNOWLEDGE]),
    );
    expect(own).toHaveLength(1);
  });

  it('grants NGG users nothing in other applications’ buckets', async () => {
    expect(await visibleNames(db, creatorA, 'crm-files')).toEqual([]);
    expect(await visibleNames(db, crmUser, 'crm-files')).toEqual([crmObject]);
  });

  it("keeps other applications' signed-in and anonymous storage queries working", async () => {
    // Regression guard: the NGG policies name a function, so `authenticated` must keep
    // EXECUTE on it or every signed-in storage query in the project would fail.
    expect(await sqlState(visibleNames(db, crmUser, 'crm-files'))).toBe('no error');
    expect(await sqlState(visibleNames(db, null, 'crm-files'))).toBe('no error');
  });

  it('lets any member read assets but only editors upload them', async () => {
    const sims = await db.query<{ id: string }>(
      `insert into ngg_simulation.simulations (organization_id, slug, reference, title, category)
       values ($1, 'talk', 'SIM-001', 'Talk', 'other') returning id`,
      [orgA],
    );
    const asset = one(
      await asApi(
        db,
        { user: creatorA },
        (tx) =>
          tx.query<{ storage_path: string }>(
            `insert into ngg_simulation.simulation_assets (organization_id, simulation_id, kind, file_name, mime_type, size_bytes)
           values ($1, $2, 'avatar', 'dana.png', 'image/png', 2000) returning storage_path`,
            [orgA, one(sims).id],
          ),
        { commit: true },
      ),
    );
    expect(await sqlState(upload(db, viewerA, ASSETS, asset.storage_path))).toBe(RLS_VIOLATION);
    await db.query(`insert into storage.objects (bucket_id, name) values ($1, $2)`, [
      ASSETS,
      asset.storage_path,
    ]);
    expect(await visibleNames(db, viewerA, ASSETS)).toEqual([asset.storage_path]);
    expect(await visibleNames(db, creatorB, ASSETS)).toEqual([]);
  });
});

const PERMISSION_OR_RLS = '42501';

describe('optional isolation guard against broad policies from other applications', () => {
  let db: TestDatabase;
  let org: string;
  let creator: string;
  let outsider: string;
  let path: string;

  beforeAll(async () => {
    db = await openProject();
    org = await createOrg(db, 'client-a');
    creator = await createMember(db, org, 'creator');
    outsider = await createAuthUser(db, 'outsider');
    const [{ id: kb }] = (await db.query<{ id: string }>(
      `insert into ngg_simulation.knowledge_bases (organization_id, name) values ($1, 'KB') returning id`,
      [org],
    )) as [{ id: string }];
    path = await registerDocument(db, creator, org, kb);
    await db.query(`insert into storage.objects (bucket_id, name) values ($1, $2)`, [
      KNOWLEDGE,
      path,
    ]);
    await db.query(
      `insert into storage.objects (bucket_id, name, owner) values ('crm-files', 'shared/report.pdf', $1)`,
      [outsider],
    );
    // Another application adds a policy that is not limited to its own bucket.
    await applyAs(
      db,
      'migrator',
      `create policy legacy_read_everything on storage.objects for select to authenticated using (true);`,
    );
  });
  afterAll(() => db.close());

  it('is flagged for review by the pre-flight check', async () => {
    const rows = await db.query<{ kind: string; item: string; result: string }>(
      readSql('checks', 'preflight.sql'),
    );
    expect(rows.find((row) => row.item === 'legacy_read_everything')?.result).toBe('REVIEW');
  });

  it('documents the risk: without the guard, a broad policy exposes NGG objects', async () => {
    expect(await visibleNames(db, outsider, KNOWLEDGE)).toEqual([path]);
  });

  it('with the guard, NGG objects stay private while other buckets behave as before', async () => {
    const crmBefore = await visibleNames(db, outsider, 'crm-files');
    await applyAs(
      db,
      'migrator',
      readSql('optional', 'ngg_simulation_storage_isolation_guard.sql'),
    );
    expect(await visibleNames(db, outsider, KNOWLEDGE)).toEqual([]);
    expect(await visibleNames(db, creator, KNOWLEDGE)).toEqual([path]);
    expect(await visibleNames(db, outsider, 'crm-files')).toEqual(crmBefore);
    expect(await sqlState(visibleNames(db, null, 'crm-files'))).toBe('no error');
  });
});
