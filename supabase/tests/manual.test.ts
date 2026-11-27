import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openProject, readSql } from './harness';
import type { Row, TestDatabase } from './harness';

/** The script as the owner would run it, with the two EDIT lines filled in. */
function firstAdminScript(first: string, second: string): string {
  const script = readSql('manual', 'first_admin.sql');
  expect(script).toContain("'<FIRST-ADMIN-EMAIL>'");
  expect(script).toContain("'<SECOND-ADMIN-EMAIL>'");
  return script
    .replace("'<FIRST-ADMIN-EMAIL>'", `'${first}'`)
    .replace("'<SECOND-ADMIN-EMAIL>'", `'${second}'`);
}

async function access(db: TestDatabase): Promise<Row[]> {
  return db.query(
    `select u.email, p.is_platform_admin, o.slug, m.role
     from ngg_simulation.profiles p
     join auth.users u on u.id = p.user_id
     left join ngg_simulation.organization_memberships m on m.user_id = p.user_id
     left join ngg_simulation.organizations o on o.id = m.organization_id
     order by u.email`,
  );
}

describe('manual/first_admin.sql', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = await openProject();
    await db.exec(`
      insert into auth.users (id, email) values
        (gen_random_uuid(), 'first.admin@example.test'),
        (gen_random_uuid(), 'second.admin@example.test');
    `);
  });

  afterEach(async () => {
    await db.close();
  });

  it('provisions two administrators by address, matching case-insensitively', async () => {
    await db.exec(firstAdminScript(' First.Admin@Example.test ', 'SECOND.ADMIN@example.test'));
    expect(await access(db)).toEqual([
      {
        email: 'first.admin@example.test',
        is_platform_admin: true,
        slug: 'ngg',
        role: 'org_admin',
      },
      {
        email: 'second.admin@example.test',
        is_platform_admin: true,
        slug: 'ngg',
        role: 'org_admin',
      },
    ]);
  });

  it('accepts a single administrator', async () => {
    await db.exec(firstAdminScript('first.admin@example.test', ''));
    expect(await access(db)).toEqual([
      {
        email: 'first.admin@example.test',
        is_platform_admin: true,
        slug: 'ngg',
        role: 'org_admin',
      },
    ]);
  });

  it('leaves auth.users unchanged', async () => {
    const before = await db.query('select * from auth.users order by id');
    await db.exec(firstAdminScript('first.admin@example.test', 'second.admin@example.test'));
    expect(await db.query('select * from auth.users order by id')).toEqual(before);
  });

  it.each([
    ['placeholders left in place', '<FIRST-ADMIN-EMAIL>', '<SECOND-ADMIN-EMAIL>'],
    ['unknown second address', 'first.admin@example.test', 'nobody@example.test'],
    ['the same account twice', 'first.admin@example.test', 'FIRST.admin@example.test'],
  ])('applies nothing when given %s', async (_case, first, second) => {
    await expect(db.exec(firstAdminScript(first, second))).rejects.toThrow();
    expect(await access(db)).toEqual([]);
    expect(await db.query('select 1 from ngg_simulation.organizations')).toEqual([]);
  });

  it('refuses to run a second time and changes nothing', async () => {
    await db.exec(firstAdminScript('first.admin@example.test', ''));
    const after = await access(db);
    await expect(
      db.exec(firstAdminScript('first.admin@example.test', 'second.admin@example.test')),
    ).rejects.toThrow(/platform administrator already exists/);
    expect(await access(db)).toEqual(after);
  });
});
