import type { DatabaseHealth } from '@ngg/shared';
import type { Connect } from './database';

type Reason = NonNullable<DatabaseHealth['reason']>;

/** Maps a connection or query failure to a coarse reason. Never returns messages or hosts. */
export function classifyDatabaseError(error: unknown): Reason {
  const code = String((error as { code?: unknown }).code ?? '');
  const message = String((error as { message?: unknown }).message ?? '').toLowerCase();
  switch (code) {
    case '28P01':
    case '28000':
      return 'authentication_failed';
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
  if (message.includes('password authentication failed')) return 'authentication_failed';
  return 'error';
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
    console.warn(JSON.stringify({ event: 'database_health', reason }));
    return { status: 'unavailable', reason, checkedAt: now().toISOString() };
  }
}
