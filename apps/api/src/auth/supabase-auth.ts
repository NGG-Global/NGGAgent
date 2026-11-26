import { z } from 'zod';
import { AppError } from '../http/errors';

/**
 * Minimal client for the shared project's Supabase Auth REST API, called only from the
 * Worker with the publishable key. Endpoints follow Supabase Auth's OpenAPI description:
 *   POST /auth/v1/token?grant_type=password | refresh_token
 *   POST /auth/v1/logout   GET /auth/v1/user   GET /auth/v1/.well-known/jwks.json
 * Nothing here changes Auth settings, providers, redirect URLs or users.
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const TokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  expires_at: z.number().int().positive().optional(),
});
export type TokenResponse = z.infer<typeof TokenResponseSchema>;

const UserResponseSchema = z.object({
  id: z.uuid(),
  email: z.string().nullable().optional(),
  role: z.string().optional(),
});
export type AuthUser = z.infer<typeof UserResponseSchema>;

const JwksSchema = z.object({ keys: z.array(z.record(z.string(), z.unknown())) });
export type Jwks = { keys: Record<string, unknown>[] };

const TIMEOUT_MS = 8000;

export class SupabaseAuthClient {
  constructor(
    private readonly baseUrl: string,
    private readonly publishableKey: string,
    private readonly fetchFn: FetchLike = (input, init) => fetch(input, init),
  ) {}

  async signInWithPassword(email: string, password: string): Promise<TokenResponse> {
    const response = await this.call('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (response.status === 400 || response.status === 401 || response.status === 422) {
      throw new AppError('invalid_credentials', 'Email or password is incorrect');
    }
    return this.parseTokens(response);
  }

  async refresh(refreshToken: string): Promise<TokenResponse> {
    const response = await this.call('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new AppError('unauthenticated', 'The session has ended');
    }
    return this.parseTokens(response);
  }

  /** Ends this session only (scope=local), leaving the user's other sessions untouched. */
  async signOut(accessToken: string): Promise<void> {
    await this.call('/auth/v1/logout?scope=local', { method: 'POST' }, accessToken).catch(
      () => undefined,
    );
  }

  /** Asks Supabase Auth to validate a token (used for projects still on shared-secret JWTs). */
  async getUser(accessToken: string): Promise<AuthUser | null> {
    const response = await this.call('/auth/v1/user', { method: 'GET' }, accessToken);
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new AppError('auth_unavailable', 'Sign-in is temporarily unavailable');
    const parsed = UserResponseSchema.safeParse(await response.json().catch(() => null));
    return parsed.success ? parsed.data : null;
  }

  async getJwks(): Promise<Jwks> {
    const response = await this.call('/auth/v1/.well-known/jwks.json', { method: 'GET' });
    if (!response.ok) throw new AppError('auth_unavailable', 'Sign-in is temporarily unavailable');
    const parsed = JwksSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success)
      throw new AppError('auth_unavailable', 'Sign-in is temporarily unavailable');
    return parsed.data;
  }

  private async call(path: string, init: RequestInit, accessToken?: string): Promise<Response> {
    const headers: Record<string, string> = {
      apikey: this.publishableKey,
      Accept: 'application/json',
    };
    if (init.body) headers['Content-Type'] = 'application/json';
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      console.warn(JSON.stringify({ event: 'auth_unreachable' }));
      throw new AppError('auth_unavailable', 'Sign-in is temporarily unavailable');
    }
    if (response.status === 429) {
      throw new AppError('rate_limited', 'Too many sign-in attempts');
    }
    if (response.status >= 500) {
      console.warn(JSON.stringify({ event: 'auth_upstream_error', status: response.status }));
      throw new AppError('auth_unavailable', 'Sign-in is temporarily unavailable');
    }
    return response;
  }

  private async parseTokens(response: Response): Promise<TokenResponse> {
    if (!response.ok) {
      console.warn(JSON.stringify({ event: 'auth_unexpected_status', status: response.status }));
      throw new AppError('auth_unavailable', 'Sign-in is temporarily unavailable');
    }
    const parsed = TokenResponseSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      throw new AppError('auth_unavailable', 'Sign-in is temporarily unavailable');
    }
    return parsed.data;
  }
}
