import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Membership, OrganizationRole, SessionResponse } from '@ngg/shared';
import type { AuthConfig } from '../config';
import type { Database } from '../db/database';
import { AppError } from '../http/errors';
import type { AppEnv } from '../http/types';
import type { SupabaseAuthClient, TokenResponse } from './supabase-auth';
import { InvalidTokenError } from './verify-token';
import type { AccessTokenVerifier, VerifiedUser } from './verify-token';
import { FailureBudget } from './failure-budget';

/** Failed token refreshes per isolate and minute before refresh attempts pause. */
const refreshFailures = new FailureBudget(20, 60_000);

type SupabaseAuthConfig = Extract<AuthConfig, { mode: 'supabase' }>;

/** Refresh tokens are single-use in Supabase Auth; the cookie only bounds how long we keep one. */
const REFRESH_COOKIE_MAX_AGE = 14 * 24 * 60 * 60;

function cookieNames(secure: boolean) {
  // The __Host- prefix pins the cookie to this exact origin (Secure, Path=/, no Domain).
  return secure
    ? { access: '__Host-ngg_access', refresh: '__Host-ngg_refresh' }
    : { access: 'ngg_access', refresh: 'ngg_refresh' };
}

/**
 * Creator sessions for the shared Supabase project.
 *
 * Authentication (who the person is) comes from Supabase Auth. Application access (whether
 * they may use NGG Simulation Studio, and in which organisations) comes only from the
 * ngg_simulation database: a valid Supabase user without an active NGG profile is refused.
 * Tokens are kept in HttpOnly, SameSite=Strict cookies and never reach browser JavaScript.
 */
export class CreatorSessions {
  private readonly names: { access: string; refresh: string };

  constructor(
    private readonly config: SupabaseAuthConfig,
    private readonly client: SupabaseAuthClient,
    private readonly verifier: AccessTokenVerifier,
    private readonly db: Database,
  ) {
    this.names = cookieNames(config.cookieSecure);
  }

  async signIn(c: Context<AppEnv>, email: string, password: string): Promise<SessionResponse> {
    const tokens = await this.client.signInWithPassword(email, password);
    let user: VerifiedUser;
    try {
      user = await this.verifier.verify(tokens.access_token);
    } catch (error) {
      await this.client.signOut(tokens.access_token);
      if (error instanceof InvalidTokenError) {
        throw new AppError('auth_unavailable', 'Sign-in is temporarily unavailable');
      }
      throw error;
    }
    let session: SessionResponse;
    try {
      session = await this.authorize(user, { audit: 'auth.sign_in' });
    } catch (error) {
      // Do not leave a Supabase session behind for someone without NGG access.
      await this.client.signOut(tokens.access_token);
      throw error;
    }
    this.writeCookies(c, tokens);
    return session;
  }

  /** The current creator, refreshing the access token once if it has expired. */
  async current(c: Context<AppEnv>): Promise<SessionResponse> {
    const user = await this.authenticate(c);
    try {
      return await this.authorize(user, {});
    } catch (error) {
      if (error instanceof AppError && error.code === 'no_app_access') this.clearCookies(c);
      throw error;
    }
  }

  /**
   * The verified Supabase identity behind the request, refreshing the access token once if it
   * has expired. This is authentication only: callers must still check application access,
   * which every database request does through begin_user_request.
   */
  async authenticate(c: Context<AppEnv>): Promise<VerifiedUser> {
    return (await this.authenticateWithToken(c)).user;
  }

  /**
   * The signed-in user, or null when this browser has no session (a participant link that
   * requires sign-in asks for it). Never throws for an anonymous visitor.
   */
  async optionalUser(c: Context<AppEnv>): Promise<VerifiedUser | null> {
    if (
      getCookie(c, this.names.access) === undefined &&
      getCookie(c, this.names.refresh) === undefined
    ) {
      return null;
    }
    return this.authenticate(c).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'unauthenticated') return null;
      throw error;
    });
  }

  /**
   * As authenticate, also returning the access token for calls the Worker makes to Supabase
   * on the user's behalf (Storage, under its policies). The token never leaves the Worker.
   */
  async authenticateWithToken(
    c: Context<AppEnv>,
  ): Promise<{ user: VerifiedUser; accessToken: string }> {
    const access = getCookie(c, this.names.access);
    const refresh = getCookie(c, this.names.refresh);

    if (access) {
      const user = await this.verifier.verify(access).catch((error: unknown) => {
        if (error instanceof InvalidTokenError) return null;
        throw error;
      });
      if (user) return { user, accessToken: access };
    }
    // Junk refresh cookies must not make the Worker call Supabase Auth without limit (the calls
    // count toward the shared project's per-address limits): failed refreshes have a budget.
    if (refresh && refreshFailures.allows()) {
      const tokens = await this.client.refresh(refresh).catch((error: unknown) => {
        if (error instanceof AppError && error.code === 'unauthenticated') {
          refreshFailures.recordFailure();
          return null;
        }
        throw error;
      });
      if (tokens) {
        const user = await this.verifier.verify(tokens.access_token).catch(() => null);
        if (user) {
          this.writeCookies(c, tokens);
          return { user, accessToken: tokens.access_token };
        }
      }
    }
    this.clearCookies(c);
    throw new AppError('unauthenticated', 'Sign-in required');
  }

  async signOut(c: Context<AppEnv>): Promise<void> {
    const access = getCookie(c, this.names.access);
    if (access) await this.client.signOut(access);
    this.clearCookies(c);
  }

  private async authorize(
    user: VerifiedUser,
    options: { audit?: string },
  ): Promise<SessionResponse> {
    const result = await this.db.asUser(user.id, async (sql, request) => {
      if (request.status !== 'ok') return { request, memberships: [] as Membership[] };
      const rows = await sql.query<{
        organization_id: string;
        slug: string;
        name: string;
        role: OrganizationRole;
      }>(
        `select o.id as organization_id, o.slug, o.name, m.role
           from ngg_simulation.organization_memberships m
           join ngg_simulation.organizations o on o.id = m.organization_id
          where m.user_id = $1 and o.status = 'active'
          order by o.name`,
        [user.id],
      );
      if (options.audit) {
        await sql.query(
          `select ngg_simulation.write_audit($1, 'profiles', $2, null, '{}'::jsonb)`,
          [options.audit, user.id],
        );
      }
      return {
        request,
        memberships: rows.map((row) => ({
          organizationId: row.organization_id,
          slug: row.slug,
          name: row.name,
          role: row.role,
        })),
      };
    });

    if (result.request.status === 'rate_limited') {
      throw new AppError('rate_limited', 'Too many requests');
    }
    if (result.request.status !== 'ok') {
      throw new AppError('no_app_access', 'This account has no access to NGG Simulation Studio');
    }
    return {
      user: {
        id: user.id,
        email: user.email,
        displayName: result.request.displayName ?? '',
        isPlatformAdmin: result.request.isPlatformAdmin,
      },
      memberships: result.memberships,
      expiresAt: user.expiresAt.toISOString(),
    };
  }

  private writeCookies(c: Context<AppEnv>, tokens: TokenResponse): void {
    const base = {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'Strict' as const,
      path: '/',
    };
    setCookie(c, this.names.access, tokens.access_token, { ...base, maxAge: tokens.expires_in });
    setCookie(c, this.names.refresh, tokens.refresh_token, {
      ...base,
      maxAge: REFRESH_COOKIE_MAX_AGE,
    });
  }

  private clearCookies(c: Context<AppEnv>): void {
    const options = { path: '/', secure: this.config.cookieSecure };
    if (getCookie(c, this.names.access) !== undefined) deleteCookie(c, this.names.access, options);
    if (getCookie(c, this.names.refresh) !== undefined)
      deleteCookie(c, this.names.refresh, options);
  }
}
