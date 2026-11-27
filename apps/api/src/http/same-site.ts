import type { Context } from 'hono';
import { AppError } from './errors';
import type { AppEnv } from './types';

/** Cookie-authenticated writes must come from this site: blocks cross-site form posts. */
export function requireSameSite(c: Context<AppEnv>): void {
  const origin = c.req.header('origin');
  const allowed = new Set([new URL(c.req.url).origin, ...c.get('config').corsAllowedOrigins]);
  if (!origin || !allowed.has(origin)) {
    throw new AppError('forbidden', 'Cross-site request refused');
  }
}
