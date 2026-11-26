import type { DatabaseHealth } from '@ngg/shared';
import type { Connect } from './database';

type Reason = NonNullable<DatabaseHealth['reason']>;

/** Maps a connection or query failure to a coarse reason. Never returns messages or hosts. */
export function classifyDatabaseError(error: unknown): Reason {
  const code = String((error as { code?: unknown }).code ?? '');
  const message = String((error as { message?: unknown }).message ?? error ?? '').toLowerCase();
  // Message keywords are only matched, never returned.
  if (message.includes('tenant or user not found')) return 'user_or_tenant_not_found';
  if (/\b(ssl|tls)\b|certificate/.test(message)) return 'tls_failed';
  if (message.includes('password authentication failed')) return 'authentication_failed';
  if (/connection (terminated|closed|reset)|network connection lost|socket hang up/.test(message)) {
    return 'connection_refused';
  }
  switch (code) {
    case '28P01':
      return 'authentication_failed';
    case '28000':
      return 'authorization_rejected';
    case '3D000':
      return 'database_not_found';
    case '3F000':
    case '42P01':
      return 'schema_missing';
    case '42501':
      return 'permission_denied';
    case '53300':
      return 'too_many_connections';
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'host_not_found';
    case 'ECONNREFUSED':
      return 'connection_refused';
    case 'ETIMEDOUT':
      return 'timeout';
  }
  if (message.includes('timeout') || message.includes('timed out')) return 'timeout';
  return 'error';
}

/**
 * A short, redacted description of a connection error for the Worker's private logs (never for
 * responses): quoted names, user@host pairs, host names and IP addresses are removed.
 */
export function redactedDetail(error: unknown): string {
  const raw = String((error as { message?: unknown }).message ?? error ?? '');
  return raw
    .replace(/"[^"]*"/g, '"…"')
    .replace(/'[^']*'/g, "'…'")
    .replace(/\S+@\S+/g, '…@…')
    .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi, '<host>')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<ip>')
    .replace(/\b[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}\b/gi, '<ip>')
    .slice(0, 160);
}

/** The error's standard code, if it looks like one (SQLSTATE or a system code). */
export function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && /^[A-Z0-9_]{2,20}$/.test(code) ? code : undefined;
}

/**
 * Connects as ngg_simulation_api and reads the one-row limits table, which proves the
 * connection, the credentials, the schema and the grants. No actor is set and nothing is
 * written.
 */
export async function checkDatabase(
  connect: Connect,
  now = () => new Date(),
): Promise<DatabaseHealth> {
  try {
    const connection = await connect();
    try {
      const rows = await connection.query<{ n: number }>(
        'select count(*)::int as n from ngg_simulation.app_limits',
      );
      if (rows[0]?.n !== 1) {
        return { status: 'unavailable', reason: 'schema_missing', checkedAt: now().toISOString() };
      }
      return { status: 'ok', checkedAt: now().toISOString() };
    } finally {
      await connection.close().catch(() => undefined);
    }
  } catch (error) {
    const reason = classifyDatabaseError(error);
    const code = errorCode(error);
    console.warn(
      JSON.stringify({
        event: 'database_health',
        reason,
        code,
        errorName: (error as { name?: unknown }).name,
        detail: redactedDetail(error),
      }),
    );
    return {
      status: 'unavailable',
      reason,
      ...(code ? { code } : {}),
      checkedAt: now().toISOString(),
    };
  }
}
