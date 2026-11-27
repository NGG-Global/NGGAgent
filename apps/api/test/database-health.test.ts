import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseHealthSchema } from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import type { Connect } from '../src/db/database';
import { classifyDatabaseError, redactedDetail } from '../src/db/health';
import { tlsFor } from '../src/db/pg';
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
      code: '28P01',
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
    ['28000', 'authorization_rejected'],
    ['3F000', 'schema_missing'],
    ['42P01', 'schema_missing'],
    ['42501', 'permission_denied'],
    ['53300', 'too_many_connections'],
    ['ENOTFOUND', 'host_not_found'],
    ['3D000', 'database_not_found'],
  ])('classifies %s as %s', (code, reason) => {
    expect(classifyDatabaseError(Object.assign(new Error('x'), { code }))).toBe(reason);
  });

  it.each([
    ['Tenant or user not found', 'user_or_tenant_not_found'],
    ['SSL connection is required', 'tls_failed'],
    ['self-signed certificate in certificate chain', 'tls_failed'],
  ])('classifies the message "%s" as %s', (message, reason) => {
    expect(classifyDatabaseError(Object.assign(new Error(message), { code: 'XX000' }))).toBe(
      reason,
    );
  });
});

describe('TLS for the database connection', () => {
  it('is on for remote hosts and off for local test databases', () => {
    expect(tlsFor('postgresql://u:p@aws-0-eu-central-1.pooler.supabase.com:5432/postgres')).toBe(
      true,
    );
    expect(tlsFor('postgres://u:p@127.0.0.1:5432/postgres')).toBe(false);
    expect(tlsFor('postgres://u:p@localhost/postgres')).toBe(false);
  });

  it('can be switched off explicitly (used for the Hyperdrive binding)', async () => {
    const { pgConnector } = await import('../src/db/pg');
    expect(typeof pgConnector('postgres://u:p@abc.hyperdrive.local:5432/db', { tls: false })).toBe(
      'function',
    );
  });

  it('leaves the decision to an explicit sslmode in the connection string', () => {
    expect(tlsFor('postgresql://u:p@db.example.test/postgres?sslmode=verify-full')).toBeUndefined();
  });
});

describe('redacted error detail for private logs', () => {
  it('removes user names, hosts and addresses', () => {
    const detail = redactedDetail(
      new Error(
        'password authentication failed for user "ngg_simulation_api.abcdefgh" at aws-1-eu-central-1.pooler.supabase.com (3.120.1.2) postgres://x:y@db.example.co',
      ),
    );
    expect(detail).not.toMatch(/abcdefgh|pooler|supabase|3\.120|example/);
    expect(detail).toContain('password authentication failed');
  });
});
