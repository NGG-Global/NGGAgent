import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseHealthSchema } from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import type { Connect } from '../src/db/database';
import { classifyDatabaseError } from '../src/db/health';
import { openProject } from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';

const env: Bindings = {
  APP_ENV: 'development',
  NGG_DATABASE_URL: 'postgres://configured-in-tests',
};

function asApiRole(db: TestDatabase): Connect {
  return async () => {
    await db.exec('begin; set local role ngg_simulation_api');
    return {
      query: (text, params) => db.query(text, params),
      close: () => db.exec('rollback'),
    };
  };
}

describe('GET /api/health/database', () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await openProject();
  });
  afterAll(() => db.close());

  it('reports ok when the API role reaches the migrated schema', async () => {
    const app = createApp({ ...createDefaultDependencies(), connectDatabase: () => asApiRole(db) });
    const body = DatabaseHealthSchema.parse(
      await (await app.request('/api/health/database', {}, env)).json(),
    );
    expect(body.status).toBe('ok');
  });

  it('reports not_configured without a connection string, without connecting', async () => {
    let connected = false;
    const app = createApp({
      ...createDefaultDependencies(),
      connectDatabase: () => async () => {
        connected = true;
        throw new Error('should not connect');
      },
    });
    const body = DatabaseHealthSchema.parse(
      await (await app.request('/api/health/database', {}, { APP_ENV: 'development' })).json(),
    );
    expect(body.status).toBe('not_configured');
    expect(connected).toBe(false);
  });

  it('reports a coarse reason and never the error text', async () => {
    const app = createApp({
      ...createDefaultDependencies(),
      connectDatabase: () => () =>
        Promise.reject(
          Object.assign(new Error('password authentication failed for user "x" host=10.0.0.1'), {
            code: '28P01',
          }),
        ),
    });
    const response = await app.request('/api/health/database', {}, { ...env });
    const text = await response.text();
    expect(DatabaseHealthSchema.parse(JSON.parse(text))).toMatchObject({
      status: 'unavailable',
      reason: 'authentication_failed',
    });
    expect(text).not.toContain('10.0.0.1');
  });

  it('caches the result for 30 seconds', async () => {
    let calls = 0;
    const app = createApp({
      ...createDefaultDependencies(),
      connectDatabase: () => () => {
        calls += 1;
        return Promise.reject(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }));
      },
    });
    const cachedEnv = { ...env };
    await app.request('/api/health/database', {}, cachedEnv);
    await app.request('/api/health/database', {}, cachedEnv);
    expect(calls).toBe(1);
  });

  it.each([
    ['3F000', 'schema_missing'],
    ['42P01', 'schema_missing'],
    ['42501', 'permission_denied'],
    ['53300', 'too_many_connections'],
    ['ENOTFOUND', 'host_not_found'],
    ['3D000', 'database_not_found'],
  ])('classifies %s as %s', (code, reason) => {
    expect(classifyDatabaseError(Object.assign(new Error('x'), { code }))).toBe(reason);
  });
});
