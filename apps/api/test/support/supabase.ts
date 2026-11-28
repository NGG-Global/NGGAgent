import { randomBytes } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { expect } from 'vitest';
import type { Connect } from '../../src/db/database';
import type { TestDatabase } from '../../../../supabase/tests/harness';

export const SUPABASE_URL = 'https://test-project.supabase.co';
export const ISSUER = `${SUPABASE_URL}/auth/v1`;

/** A stand-in for Supabase Auth's REST API, issuing real ES256 tokens. */
export class FakeSupabaseAuth {
  readonly users = new Map<string, { id: string; password: string }>();
  readonly refreshTokens = new Map<string, string>();
  readonly hsTokens = new Map<string, string>();
  logouts = 0;
  /** Requests the Worker made to Supabase Auth, by path (to check what forged credentials cause). */
  readonly upstream: string[] = [];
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
    this.upstream.push(url.pathname);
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

export function testConnector(db: TestDatabase): Connect {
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

export function cookieHeader(response: Response, previous = ''): string {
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
