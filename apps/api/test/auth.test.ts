import { randomBytes } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiErrorSchema, HealthResponseSchema, SessionResponseSchema } from '@ngg/shared';
import { createApp, createDefaultDependencies } from '../src/app';
import type { Bindings } from '../src/config';
import { ConfigError, parseConfig } from '../src/config';
import type { Connect } from '../src/db/database';
import {
  createAuthUser,
  createMember,
  createOrg,
  openProject,
  provisionProfile,
} from '../../../supabase/tests/harness';
import type { TestDatabase } from '../../../supabase/tests/harness';

const SUPABASE_URL = 'https://test-project.supabase.co';
const ISSUER = `${SUPABASE_URL}/auth/v1`;

/** A stand-in for Supabase Auth's REST API, issuing real ES256 tokens. */
class FakeSupabaseAuth {
  readonly users = new Map<string, { id: string; password: string }>();
  readonly refreshTokens = new Map<string, string>();
  readonly hsTokens = new Map<string, string>();
  logouts = 0;
  private keys!: { privateKey: CryptoKey; jwk: Record<string, unknown> };

  async init() {
    const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
    const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'ES256', use: 'sig' };
    this.keys = { privateKey, jwk };
  }

  async accessToken(
    userId: string,
    options: { expiresIn?: string | number; issuer?: string; key?: CryptoKey } = {},
  ) {
    return new SignJWT({ role: 'authenticated', email: `${userId}@example.test` })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setSubject(userId)
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? '1h')
      .sign(options.key ?? this.keys.privateKey);
  }

  private async tokens(userId: string) {
    const refresh = randomBytes(16).toString('hex');
    this.refreshTokens.set(refresh, userId);
    return {
      access_token: await this.accessToken(userId),
      refresh_token: refresh,
      expires_in: 3600,
      token_type: 'bearer',
    };
  }

  fetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input);
    expect(url.origin).toBe(SUPABASE_URL);
    expect(new Headers(init?.headers).get('apikey')).toBe('sb_publishable_test');
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    if (url.pathname === '/auth/v1/.well-known/jwks.json') return json({ keys: [this.keys.jwk] });
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const { email, password } = JSON.parse(String(init?.body)) as {
        email: string;
        password: string;
      };
      const user = this.users.get(email);
      if (!user || user.password !== password) return json({ error: 'invalid_grant' }, 400);
      return json(await this.tokens(user.id));
    }
    if (
      url.pathname === '/auth/v1/token' &&
      url.searchParams.get('grant_type') === 'refresh_token'
    ) {
      const { refresh_token } = JSON.parse(String(init?.body)) as { refresh_token: string };
      const userId = this.refreshTokens.get(refresh_token);
      if (!userId) return json({ error: 'invalid_grant' }, 400);
      this.refreshTokens.delete(refresh_token); // single use
      return json(await this.tokens(userId));
    }
    if (url.pathname === '/auth/v1/logout') {
      this.logouts += 1;
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/auth/v1/user') {
      const token = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? '';
      const userId = this.hsTokens.get(token);
      return userId
        ? json({ id: userId, email: null, role: 'authenticated' })
        : json({ msg: 'invalid' }, 401);
    }
    return json({ error: 'not found' }, 404);
  };
}

function testConnector(db: TestDatabase): Connect {
  // The test database connection is a superuser; assume the API role as the Worker would log in.
  return async () => ({
    async query<T extends Record<string, unknown>>(text: string, params: readonly unknown[] = []) {
      if (text === 'begin') {
        await db.exec('begin; set local role ngg_simulation_api');
        return [] as T[];
      }
      return db.query<T>(text, params);
    },
    close: async () => undefined,
  });
}

function cookieHeader(response: Response, previous = ''): string {
  const jar = new Map(
    previous
      .split('; ')
      .filter(Boolean)
      .map((pair) => pair.split('=') as [string, string]),
  );
  for (const line of response.headers.getSetCookie()) {
    const [pair = ''] = line.split(';');
    const [name = '', value = ''] = pair.split('=');
    if (value === '' || /max-age=0/i.test(line)) jar.delete(name);
    else jar.set(name, value);
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}

describe('creator sign-in against the shared Supabase project', () => {
  let db: TestDatabase;
  const auth = new FakeSupabaseAuth();
  let creator: string;
  let outsider: string;
  let suspended: string;
  let app: ReturnType<typeof createApp>;
  let env: Bindings;

  beforeAll(async () => {
    await auth.init();
    db = await openProject();
    const org = await createOrg(db, 'client-a');
    creator = await createMember(db, org, 'creator');
    outsider = await createAuthUser(db, 'outsider');
    suspended = await createAuthUser(db, 'suspended');
    await provisionProfile(db, suspended, { status: 'suspended' });
    auth.users.set('creator@example.test', { id: creator, password: 'correct horse' });
    auth.users.set('outsider@example.test', { id: outsider, password: 'correct horse' });
    auth.users.set('suspended@example.test', { id: suspended, password: 'correct horse' });
  });
  afterAll(() => db.close());

  beforeEach(() => {
    app = createApp({
      ...createDefaultDependencies(),
      fetch: auth.fetch,
      connectDatabase: () => testConnector(db),
    });
    env = {
      APP_ENV: 'development',
      AUTH_MODE: 'supabase',
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      NGG_DATABASE_URL: 'postgres://configured-in-tests',
      AUTH_COOKIE_SECURE: 'true',
    };
    auth.logouts = 0;
  });

  const signIn = (
    email: string,
    password = 'correct horse',
    origin: string | null = 'http://localhost',
  ) =>
    app.request(
      '/api/auth/sign-in',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(origin ? { Origin: origin } : {}),
          'cf-connecting-ip': randomBytes(4).toString('hex'),
        },
        body: JSON.stringify({ email, password }),
      },
      env,
    );
  const session = (cookie: string) =>
    app.request('/api/auth/session', { headers: { Cookie: cookie } }, env);

  it('signs in a provisioned creator and keeps the tokens in HttpOnly cookies only', async () => {
    const response = await signIn('creator@example.test');
    expect(response.status).toBe(200);
    const body = SessionResponseSchema.parse(await response.json());
    expect(body.user.id).toBe(creator);
    expect(body.memberships).toEqual([
      expect.objectContaining({ slug: 'client-a', role: 'creator' }),
    ]);
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(2);
    for (const line of cookies) {
      expect(line).toMatch(/^__Host-ngg_(access|refresh)=/);
      expect(line).toMatch(/HttpOnly/);
      expect(line).toMatch(/Secure/);
      expect(line).toMatch(/SameSite=Strict/);
      expect(line).toMatch(/Path=\//);
      expect(line).not.toMatch(/Domain=/i);
    }
    const audit = await db.query(
      `select 1 from ngg_simulation.audit_events where action = 'auth.sign_in' and target_id = $1`,
      [creator],
    );
    expect(audit).toHaveLength(1);

    const again = await session(cookieHeader(response));
    expect(again.status).toBe(200);
    expect(SessionResponseSchema.parse(await again.json()).user.id).toBe(creator);
  });

  it('refuses an existing Supabase user without an NGG profile, and ends the Supabase session it opened', async () => {
    const response = await signIn('outsider@example.test');
    expect(response.status).toBe(403);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe('no_app_access');
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(auth.logouts).toBe(1);
  });

  it('refuses a suspended profile', async () => {
    const response = await signIn('suspended@example.test');
    expect(response.status).toBe(403);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe('no_app_access');
  });

  it('reports wrong credentials without detail', async () => {
    const response = await signIn('creator@example.test', 'wrong');
    expect(response.status).toBe(401);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe('invalid_credentials');
  });

  it('refuses sign-in from another site or without an Origin header', async () => {
    expect(
      (await signIn('creator@example.test', 'correct horse', 'https://evil.example')).status,
    ).toBe(403);
    expect((await signIn('creator@example.test', 'correct horse', null)).status).toBe(403);
  });

  it('refreshes an expired access token once, rotating both cookies', async () => {
    const first = await signIn('creator@example.test');
    const cookie = cookieHeader(first).replace(
      /__Host-ngg_access=[^;]+/,
      `__Host-ngg_access=${await auth.accessToken(creator, { expiresIn: Math.floor(Date.now() / 1000) - 60 })}`,
    );
    const response = await session(cookie);
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toHaveLength(2);
    // The old refresh token was single-use.
    const replay = await session(cookie);
    expect(replay.status).toBe(401);
  });

  it('rejects tokens signed by another key or issued by another project', async () => {
    const { privateKey } = await generateKeyPair('ES256');
    for (const token of [
      await auth.accessToken(creator, { key: privateKey }),
      await auth.accessToken(creator, { issuer: 'https://other-project.supabase.co/auth/v1' }),
      'not-a-token',
    ]) {
      const response = await session(`__Host-ngg_access=${token}`);
      expect(response.status).toBe(401);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe('unauthenticated');
    }
  });

  it('validates legacy shared-secret tokens through Supabase Auth instead of holding the secret', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        sub: creator,
        role: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ).toString('base64url');
    const token = `${header}.${payload}.signature-checked-by-supabase`;
    auth.hsTokens.set(token, creator);
    expect((await session(`__Host-ngg_access=${token}`)).status).toBe(200);
    expect((await session(`__Host-ngg_access=${header}.${payload}.forged`)).status).toBe(401);
  });

  it('signs out: ends the Supabase session and clears the cookies', async () => {
    const first = await signIn('creator@example.test');
    const response = await app.request(
      '/api/auth/sign-out',
      { method: 'POST', headers: { Cookie: cookieHeader(first), Origin: 'http://localhost' } },
      env,
    );
    expect(response.status).toBe(204);
    expect(auth.logouts).toBe(1);
    expect(response.headers.getSetCookie().every((line) => /Max-Age=0/i.test(line))).toBe(true);
  });

  it('throttles repeated sign-in attempts from one address', async () => {
    const attempt = () =>
      app.request(
        '/api/auth/sign-in',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'http://localhost',
            'cf-connecting-ip': '203.0.113.7',
          },
          body: JSON.stringify({ email: 'creator@example.test', password: 'wrong' }),
        },
        env,
      );
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await attempt()).status);
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('reports the database as unavailable without leaking details', async () => {
    const broken = createApp({
      ...createDefaultDependencies(),
      fetch: auth.fetch,
      connectDatabase: () => () =>
        Promise.reject(new Error('connect ECONNREFUSED 10.0.0.1:5432 password=hunter2')),
    });
    const response = await broken.request(
      '/api/auth/sign-in',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
        body: JSON.stringify({ email: 'creator@example.test', password: 'correct horse' }),
      },
      env,
    );
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(ApiErrorSchema.parse(JSON.parse(text)).error.code).toBe('database_unavailable');
    expect(text).not.toContain('hunter2');
  });

  it('reports Supabase mode in the health check without contacting the database', async () => {
    const health = HealthResponseSchema.parse(
      await (await app.request('/api/health', {}, env)).json(),
    );
    expect(health.auth).toBe('supabase');
    expect(health.database).toBe('configured');
  });
});

describe('demo mode and configuration', () => {
  it('keeps demo mode free of sign-in', async () => {
    const app = createApp();
    const env: Bindings = { APP_ENV: 'development' };
    const health = HealthResponseSchema.parse(
      await (await app.request('/api/health', {}, env)).json(),
    );
    expect(health).toMatchObject({ auth: 'demo', database: 'not_configured' });
    const response = await app.request('/api/auth/session', {}, env);
    expect(response.status).toBe(501);
  });

  it('requires the Supabase settings and a database connection in Supabase mode', () => {
    expect(() => parseConfig({ AUTH_MODE: 'supabase' })).toThrow(
      /SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, NGG_DATABASE_URL or HYPERDRIVE/,
    );
  });

  it('treats empty values from a copied .dev.vars.example as unset', () => {
    const config = parseConfig({
      AUTH_MODE: '',
      SUPABASE_URL: '',
      AUTH_COOKIE_SECURE: '',
      NGG_DATABASE_URL: '',
    });
    expect(config.auth.mode).toBe('demo');
    expect(config.databaseConfigured).toBe(false);
  });

  it('refuses project-wide secret keys', () => {
    expect(() =>
      parseConfig({
        AUTH_MODE: 'supabase',
        SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc',
        NGG_DATABASE_URL: 'postgres://x',
      }),
    ).toThrow(ConfigError);
  });

  it('requires https for Supabase outside local development', () => {
    expect(() =>
      parseConfig({
        AUTH_MODE: 'supabase',
        APP_ENV: 'production',
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
        NGG_DATABASE_URL: 'postgres://x',
      }),
    ).toThrow(/https/);
  });

  it('prefers the Hyperdrive binding and never exposes connection details in the config', () => {
    const config = parseConfig({
      AUTH_MODE: 'supabase',
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
      HYPERDRIVE: { connectionString: 'postgres://user:pw@host/db' },
    });
    expect(config.databaseConfigured).toBe(true);
    expect(JSON.stringify(config)).not.toContain('pw@host');
  });
});
