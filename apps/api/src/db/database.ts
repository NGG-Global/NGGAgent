import { AppError } from '../http/errors';

/**
 * Access to schema ngg_simulation as the ngg_simulation_api role.
 *
 * Every unit of work is one transaction that starts with exactly one request entry point
 * (begin_user_request or begin_participant_request, or none for anonymous link redemption).
 * The entry point records the actor for the row level security policies and applies the
 * per-request rate limit in the same round trip. The role's search_path is empty, so all
 * SQL here is schema-qualified.
 */

export interface SqlClient {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<T[]>;
}

export interface DatabaseConnection extends SqlClient {
  close(): Promise<void>;
}

export type Connect = () => Promise<DatabaseConnection>;

export interface ParticipantRequest {
  sessionId: string;
  status: 'active' | 'ended' | 'expired';
  organizationId: string;
  versionId: string;
  learnerTurns: number;
}

export type UserRequestStatus = 'ok' | 'no_access' | 'suspended' | 'rate_limited';

export interface UserRequest {
  status: UserRequestStatus;
  displayName: string | null;
  isPlatformAdmin: boolean;
}

/** SQLSTATEs raised by the ngg_simulation functions (see migration 3) and their API codes. */
const SQLSTATE_TO_ERROR: Record<string, ConstructorParameters<typeof AppError>[0]> = {
  NG401: 'unauthenticated',
  NG403: 'forbidden',
  NG404: 'not_found',
  NG409: 'conflict',
  NG410: 'conflict',
  NG413: 'payload_too_large',
  NG422: 'validation_failed',
  NG429: 'rate_limited',
  NG507: 'capacity_exceeded',
  '42501': 'forbidden',
  '23503': 'validation_failed',
  '23505': 'conflict',
  '23514': 'validation_failed',
  '57014': 'database_unavailable',
};

function translate(error: unknown): Error {
  if (error instanceof AppError) return error;
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string') {
    const mapped = SQLSTATE_TO_ERROR[code];
    if (mapped) return new AppError(mapped, 'The request could not be completed');
    // Log the SQLSTATE only: messages can echo values.
    console.error(JSON.stringify({ event: 'database_error', sqlstate: code }));
    return new AppError('internal_error', 'An unexpected error occurred');
  }
  console.error(JSON.stringify({ event: 'database_unavailable' }));
  return new AppError('database_unavailable', 'The database is temporarily unavailable');
}

export class Database {
  constructor(private readonly connect: Connect) {}

  /** Work done for a signed-in creator. `fn` runs only if the user has application access. */
  async asUser<T>(
    userId: string,
    fn: (sql: SqlClient, request: UserRequest) => Promise<T>,
  ): Promise<T> {
    return this.transaction(async (sql) => {
      const [row] = await sql.query<{
        status: UserRequestStatus;
        display_name: string | null;
        is_platform_admin: boolean;
      }>('select * from ngg_simulation.begin_user_request($1)', [userId]);
      const request: UserRequest = {
        status: row?.status ?? 'no_access',
        displayName: row?.display_name ?? null,
        isPlatformAdmin: row?.is_platform_admin ?? false,
      };
      return fn(sql, request);
    });
  }

  /**
   * Work for a participant holding a session token. `fn` runs only for a valid token; the
   * session may have ended or expired (the caller decides what is still allowed).
   */
  async asParticipant<T>(
    sessionId: string,
    tokenHash: string,
    fn: (sql: SqlClient, session: ParticipantRequest) => Promise<T>,
  ): Promise<T> {
    return this.transaction(async (sql) => {
      const [row] = await sql.query<{
        status: string;
        session_status: 'active' | 'ended' | 'expired' | null;
        organization_id: string | null;
        version_id: string | null;
        turn_count: number | null;
      }>(`select * from ngg_simulation.begin_participant_request($1, decode($2, 'hex'))`, [
        sessionId,
        tokenHash,
      ]);
      if (!row || row.status === 'invalid' || !row.session_status) {
        throw new AppError('unauthenticated', 'No participant session');
      }
      if (row.status === 'rate_limited') throw new AppError('rate_limited', 'Too many requests');
      return fn(sql, {
        sessionId,
        status: row.session_status,
        organizationId: row.organization_id ?? '',
        versionId: row.version_id ?? '',
        learnerTurns: Number(row.turn_count ?? 0),
      });
    });
  }

  /** Work without an actor: only the anonymous runtime functions and app_limits are usable. */
  async anonymous<T>(fn: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.transaction(fn);
  }

  private async transaction<T>(fn: (sql: SqlClient) => Promise<T>): Promise<T> {
    let connection: DatabaseConnection;
    try {
      connection = await this.connect();
    } catch {
      console.error(JSON.stringify({ event: 'database_connect_failed' }));
      throw new AppError('database_unavailable', 'The database is temporarily unavailable');
    }
    try {
      await connection.query('begin');
      const result = await fn(connection);
      await connection.query('commit');
      return result;
    } catch (error) {
      await connection.query('rollback').catch(() => undefined);
      throw translate(error);
    } finally {
      await connection.close().catch(() => undefined);
    }
  }
}
