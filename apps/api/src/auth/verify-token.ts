import { createLocalJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
import type { JSONWebKeySet } from 'jose';
import { z } from 'zod';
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
const INTROSPECTION_TTL_MS = 60 * 1000;
const MAX_INTROSPECTION_ENTRIES = 500;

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

  constructor(
    private readonly client: SupabaseAuthClient,
    private readonly issuer: string,
    private readonly now: () => number = Date.now,
  ) {}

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
    if (!this.jwks || !fresh || !knowsKid) {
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

    const user = await this.client.getUser(token);
    if (!user || (user.role && user.role !== 'authenticated')) {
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
