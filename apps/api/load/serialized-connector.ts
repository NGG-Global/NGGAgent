import type { Connect } from '../src/db/database';
import type { TestDatabase } from '../../../supabase/tests/harness';

export interface DatabaseStats {
  transactions: number;
  /** Statements sent, including begin/commit (Hyperdrive counts queries per day). */
  queries: number;
  /** Real milliseconds each transaction waited for the connection. */
  waits: number[];
  /** Real milliseconds each transaction held it. */
  holds: number[];
}

/**
 * One PGlite database behind a single connection that serves one transaction at a time, from
 * `begin` to `commit`/`rollback`. Concurrent requests queue for it, which models the worst case
 * of database contention (a pool of one) and keeps transactions from interleaving on PGlite's
 * single session. `queryDelayMs` adds a fixed delay per statement (network round trip).
 */
export function serializedConnector(
  db: TestDatabase,
  stats: DatabaseStats,
  queryDelayMs = 0,
): Connect {
  let tail: Promise<void> = Promise.resolve();
  return async () => {
    const requested = Date.now();
    let release!: () => void;
    const previous = tail;
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    const acquired = Date.now();
    stats.transactions += 1;
    stats.waits.push(acquired - requested);
    let released = false;
    const done = () => {
      if (released) return;
      released = true;
      stats.holds.push(Date.now() - acquired);
      release();
    };
    const pause = () =>
      queryDelayMs > 0 ? new Promise((resolve) => setTimeout(resolve, queryDelayMs)) : null;
    return {
      async query<T extends Record<string, unknown>>(
        text: string,
        params: readonly unknown[] = [],
      ) {
        stats.queries += 1;
        await pause();
        if (text === 'begin') {
          // The test database user is a superuser: assume the API role, as the Worker logs in.
          await db.exec('begin; set local role ngg_simulation_api');
          return [] as T[];
        }
        return db.query<T>(text, params);
      },
      close: async () => done(),
    };
  };
}
