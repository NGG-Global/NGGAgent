import { Hono } from 'hono';
import type { Context } from 'hono';
import { SignInRequestSchema } from '@ngg/shared';
import type { CreatorSessions } from '../auth/session';
import { AppError } from '../http/errors';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';

/** Resolves the creator-session service for the current configuration, or null in demo mode. */
export type SessionsResolver = (c: Context<AppEnv>) => CreatorSessions | null;

const SIGN_IN_WINDOW_MS = 10 * 60 * 1000;
const SIGN_IN_ATTEMPTS = 10;

/**
 * Per-isolate throttle on sign-in attempts by client address. Supabase Auth applies its
 * own limits as well; this keeps failed attempts from this Worker well below them, since
 * all of the Worker's calls reach Supabase from Cloudflare's addresses.
 */
class SignInThrottle {
  private readonly attempts = new Map<string, number[]>();

  allow(key: string, now = Date.now()): boolean {
    const recent = (this.attempts.get(key) ?? []).filter((at) => now - at < SIGN_IN_WINDOW_MS);
    if (recent.length >= SIGN_IN_ATTEMPTS) {
      this.attempts.set(key, recent);
      return false;
    }
    recent.push(now);
    if (this.attempts.size > 5000) this.attempts.clear();
    this.attempts.set(key, recent);
    return true;
  }
}

/** Cookie-authenticated writes must come from this site: blocks cross-site form posts. */
function requireSameSite(c: Context<AppEnv>): void {
  const origin = c.req.header('origin');
  const allowed = new Set([new URL(c.req.url).origin, ...c.get('config').corsAllowedOrigins]);
  if (!origin || !allowed.has(origin)) {
    throw new AppError('forbidden', 'Cross-site request refused');
  }
}

export function authRoutes(resolveSessions: SessionsResolver) {
  const throttle = new SignInThrottle();

  const sessionsOrDemo = (c: Context<AppEnv>): CreatorSessions => {
    const sessions = resolveSessions(c);
    if (!sessions) {
      throw new AppError('not_implemented', 'Sign-in is not enabled in demo mode');
    }
    return sessions;
  };

  return new Hono<AppEnv>()
    .post('/sign-in', async (c) => {
      const sessions = sessionsOrDemo(c);
      requireSameSite(c);
      const client = c.req.header('cf-connecting-ip') ?? 'unknown';
      if (!throttle.allow(client)) {
        throw new AppError('rate_limited', 'Too many sign-in attempts');
      }
      const body = await readJson(c, SignInRequestSchema);
      const session = await sessions.signIn(c, body.email, body.password);
      console.warn(JSON.stringify({ event: 'sign_in', requestId: c.get('requestId') }));
      return c.json(session);
    })
    .get('/session', async (c) => {
      const sessions = sessionsOrDemo(c);
      return c.json(await sessions.current(c));
    })
    .post('/sign-out', async (c) => {
      const sessions = sessionsOrDemo(c);
      requireSameSite(c);
      await sessions.signOut(c);
      return c.body(null, 204);
    });
}
