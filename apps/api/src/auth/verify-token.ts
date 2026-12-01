import { createLocalJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
import type { JSONWebKeySet } from 'jose';
import { z } from 'zod';
import { FailureBudget } from './failure-budget';
import type { SupabaseAuthClient } from './supabase-auth';

/**
 * Verifies Supabase access tokens without holding any Supabase secret.
 *   - Asymmetric signing keys (ES256/RS256): verified locally against the project's JWKS,
 *     cached for 10 minutes and refreshed once when an unknown key id appears.
 *   - Legacy shared-secret tokens (HS256): validated by Supabase Auth itself
 *     (GET /auth/v1/user), cached briefly per token, so the legacy JWT secret, which
 *     could forge tokens for every application in the project, is never needed.
 * Authentication only: whether the user may use NGG Simulation Studio is decided
 * afterwards by the database (profiles and memberships).
 */

export interface VerifiedUser {
  id: string;
  email: string | null;
  expiresAt: Date;
}

const ClaimsSchema = z.object({
  sub: z.uuid(),
  role: z.literal('authenticated'),
  email: z.string().optional(),
  exp: z.number().int(),
});

const JWKS_TTL_MS = 10 * 60 * 1000;
/** An unknown key id refetches the key set at most this often (forged ids cannot force more). */
const UNKNOWN_KID_REFETCH_MS = 60 * 1000;
const INTROSPECTION_TTL_MS = 60 * 1000;
const MAX_INTROSPECTION_ENTRIES = 500;
/** Rejected legacy tokens per isolate and minute before upstream checks pause (FailureBudget). */
const INTROSPECTION_FAILURE_LIMIT = 20;

export class InvalidTokenError extends Error {
  override readonly name = 'InvalidTokenError';
}

export class AccessTokenVerifier {
  private jwks: {
    set: ReturnType<typeof createLocalJWKSet>;
    kids: Set<string>;
    at: number;
  } | null = null;
  private readonly introspected = new Map<string, { user: VerifiedUser; until: number }>();
  private lastJwksFetch = Number.NEGATIVE_INFINITY;
  private readonly introspectionFailures: FailureBudget;

  constructor(
    private readonly client: SupabaseAuthClient,
    private readonly issuer: string,
    private readonly now: () => number = Date.now,
  ) {
    this.introspectionFailures = new FailureBudget(INTROSPECTION_FAILURE_LIMIT, 60_000, now);
  }

  async verify(token: string): Promise<VerifiedUser> {
    let alg: string | undefined;
    let kid: string | undefined;
    try {
      ({ alg, kid } = decodeProtectedHeader(token));
    } catch {
      throw new InvalidTokenError('malformed token');
    }
    if (alg === 'ES256' || alg === 'RS256') return this.verifyWithJwks(token, kid);
    if (alg === 'HS256') return this.verifyWithAuthServer(token);
    throw new InvalidTokenError('unsupported algorithm');
  }

  private async keySet(kid: string | undefined) {
    const fresh = this.jwks && this.now() - this.jwks.at < JWKS_TTL_MS;
    const knowsKid = !kid || this.jwks?.kids.has(kid);
    if (this.jwks && fresh && !knowsKid) {
      // A key id the current set does not know: refetch (keys are rotated), but not more than
      // once a minute, so tokens with invented key ids cannot make the Worker call Supabase.
      if (this.now() - this.lastJwksFetch < UNKNOWN_KID_REFETCH_MS) {
        throw new InvalidTokenError('unknown signing key');
      }
    }
    if (!this.jwks || !fresh || !knowsKid) {
      this.lastJwksFetch = this.now();
      const jwks = (await this.client.getJwks()) as unknown as JSONWebKeySet;
      this.jwks = {
        set: createLocalJWKSet(jwks),
        kids: new Set(jwks.keys.map((key) => key.kid).filter((id): id is string => Boolean(id))),
        at: this.now(),
      };
    }
    return this.jwks.set;
  }

  private async verifyWithJwks(token: string, kid: string | undefined): Promise<VerifiedUser> {
    const keys = await this.keySet(kid);
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: this.issuer,
        audience: 'authenticated',
        algorithms: ['ES256', 'RS256'],
        currentDate: new Date(this.now()),
      });
      const claims = ClaimsSchema.parse(payload);
      return {
        id: claims.sub,
        email: claims.email ?? null,
        expiresAt: new Date(claims.exp * 1000),
      };
    } catch {
      throw new InvalidTokenError('token rejected');
    }
  }

  private async verifyWithAuthServer(token: string): Promise<VerifiedUser> {
    const key = await sha256(token);
    const cached = this.introspected.get(key);
    if (cached && cached.until > this.now()) return cached.user;
    // Cheap local checks first: a token for another issuer, already expired or not a user's
    // token is refused without asking Supabase Auth.
    if (!plausibleLegacyToken(token, this.issuer, this.now())) {
      throw new InvalidTokenError('token rejected');
    }
    if (!this.introspectionFailures.allows()) {
      throw new InvalidTokenError('too many rejected tokens');
    }

    const user = await this.client.getUser(token);
    if (!user || (user.role && user.role !== 'authenticated')) {
      this.introspectionFailures.recordFailure();
      throw new InvalidTokenError('token rejected by Supabase Auth');
    }
    // The token was accepted by Supabase Auth; read its expiry for the cookie lifetime.
    const exp = readExp(token);
    if (exp === null || exp * 1000 <= this.now()) throw new InvalidTokenError('token expired');
    const verified: VerifiedUser = {
      id: user.id,
      email: user.email ?? null,
      expiresAt: new Date(exp * 1000),
    };
    if (this.introspected.size >= MAX_INTROSPECTION_ENTRIES) this.introspected.clear();
    this.introspected.set(key, {
      user: verified,
      until: Math.min(this.now() + INTROSPECTION_TTL_MS, exp * 1000),
    });
    return verified;
  }
}

/** The issuer, audience role, subject and expiry a Supabase access token must carry. */
function plausibleLegacyToken(token: string, issuer: string, now: number): boolean {
  const payload = token.split('.')[1];
  if (!payload) return false;
  try {
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as {
      iss?: unknown;
      role?: unknown;
      sub?: unknown;
      exp?: unknown;
    };
    return (
      claims.iss === issuer &&
      claims.role === 'authenticated' &&
      typeof claims.sub === 'string' &&
      /^[0-9a-f-]{36}$/i.test(claims.sub) &&
      typeof claims.exp === 'number' &&
      claims.exp * 1000 > now
    );
  } catch {
    return false;
  }
}

function readExp(token: string): number | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as {
      exp?: unknown;
    };
    return typeof json.exp === 'number' ? json.exp : null;
  } catch {
    return null;
  }
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
