import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PERMISSION_DENIED,
  asApi,
  asSupabase,
  createLink,
  createMember,
  createOrg,
  createPublishedSimulation,
  one,
  openProject,
  sqlState,
  startSession,
} from './harness';
import type { TestDatabase } from './harness';

/** Builder drafts hold hidden character and evaluator instructions: editors only. */
describe('simulation drafts (migration 6)', () => {
  let db: TestDatabase;
  let orgA: string;
  let orgB: string;
  let creatorA: string;
  let viewerA: string;
  let creatorB: string;
  let simulationA: string;
  const SECRET = 'DRAFT-SECRET-CANARY';

  beforeAll(async () => {
    db = await openProject();
    orgA = await createOrg(db, 'drafts-a');
    orgB = await createOrg(db, 'drafts-b');
    creatorA = await createMember(db, orgA, 'creator');
    viewerA = await createMember(db, orgA, 'viewer');
    creatorB = await createMember(db, orgB, 'creator');
    simulationA = await asApi(
      db,
      { user: creatorA },
      async (tx) => {
        const sim = one(
          await tx.query<{ id: string }>(
            `insert into ngg_simulation.simulations (organization_id, slug, reference, title, category)
             values ($1, 'sim-001', 'SIM-001', 'Draft', 'other') returning id`,
            [orgA],
          ),
        );
        // The canary stands in for hidden character and evaluator instructions.
        await tx.query(
          `insert into ngg_simulation.simulation_drafts (simulation_id, organization_id, schema_version, definition)
           values ($1, $2, 1, jsonb_build_object('secret', $3::text))`,
          [sim.id, orgA, SECRET],
        );
        return sim.id;
      },
      { commit: true },
    );
  });
  afterAll(() => db.close());

  const readDrafts = (actor: Parameters<typeof asApi>[1]) =>
    asApi(db, actor, (tx) => tx.query('select * from ngg_simulation.simulation_drafts'));

  it('stamps the editor, starts at revision 1 and increases it on every save', async () => {
    const before = one(
      await db.query<{ revision: number; updated_by: string }>(
        'select revision, updated_by from ngg_simulation.simulation_drafts where simulation_id = $1',
        [simulationA],
      ),
    );
    expect(before).toEqual({ revision: 1, updated_by: creatorA });
    const after = await asApi(db, { user: creatorA }, async (tx) =>
      one(
        await tx.query<{ revision: number }>(
          `update ngg_simulation.simulation_drafts set definition = '{"edited": true}'::jsonb
            where simulation_id = $1 returning revision`,
          [simulationA],
        ),
      ),
    );
    expect(after.revision).toBe(2);
  });

  it('does not let the API choose the revision, the editor or the organisation', async () => {
    for (const column of ['revision = 99', 'updated_by = null', `organization_id = '${orgB}'`]) {
      expect(
        await sqlState(
          asApi(db, { user: creatorA }, (tx) =>
            tx.query(`update ngg_simulation.simulation_drafts set ${column}`),
          ),
        ),
      ).toBe(PERMISSION_DENIED);
    }
  });

  it('is readable only by editors of the same organisation', async () => {
    expect(await readDrafts({ user: creatorA })).toHaveLength(1);
    expect(await readDrafts({ user: viewerA })).toEqual([]);
    expect(await readDrafts({ user: creatorB })).toEqual([]);
    expect(await readDrafts('none')).toEqual([]);
  });

  it('cannot be written for another organisation or by a viewer', async () => {
    const insert = (user: string) =>
      asApi(db, { user }, (tx) =>
        tx.query(
          `insert into ngg_simulation.simulation_drafts (simulation_id, organization_id, schema_version, definition)
           values ($1, $2, 1, '{}'::jsonb)`,
          [simulationA, orgA],
        ),
      );
    expect(await sqlState(insert(creatorB))).toBe(PERMISSION_DENIED);
    expect(await sqlState(insert(viewerA))).toBe(PERMISSION_DENIED);
    const updated = await asApi(db, { user: viewerA }, (tx) =>
      tx.query(
        `update ngg_simulation.simulation_drafts set definition = '{}'::jsonb returning simulation_id`,
      ),
    );
    expect(updated).toEqual([]);
  });

  it('is invisible to participants', async () => {
    const published = await createPublishedSimulation(db, orgA, 'drafts-published');
    const link = await createLink(db, orgA, published);
    const session = await startSession(db, link.hash);
    const rows = await asApi(
      db,
      { participant: { sessionId: session.sessionId, tokenHash: session.tokenHash } },
      (tx) => tx.query('select * from ngg_simulation.simulation_drafts'),
    );
    expect(rows).toEqual([]);
  });

  it('is unreachable through the Supabase Data API roles', async () => {
    for (const role of ['anon', 'authenticated', 'service_role'] as const) {
      expect(
        await sqlState(
          asSupabase(db, role, creatorA, (tx) =>
            tx.query('select * from ngg_simulation.simulation_drafts'),
          ),
        ),
      ).toBe(PERMISSION_DENIED);
    }
  });

  it('is removed with its simulation', async () => {
    await db.query('delete from ngg_simulation.simulations where id = $1', [simulationA]);
    expect(
      await db.query('select 1 from ngg_simulation.simulation_drafts where simulation_id = $1', [
        simulationA,
      ]),
    ).toEqual([]);
  });
});
