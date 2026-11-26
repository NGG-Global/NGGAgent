import pg from 'pg';
import type { Connect } from './database';

/**
 * Opens one connection per unit of work with node-postgres. In Cloudflare Workers this
 * uses TCP sockets (nodejs_compat); with a Hyperdrive binding, Hyperdrive pools the
 * connections. Sockets are created inside the request, never at module scope.
 */
export function pgConnector(connectionString: string): Connect {
  return async () => {
    const client = new pg.Client({
      connectionString,
      connectionTimeoutMillis: 5000,
      application_name: 'ngg-simulation-studio',
    });
    await client.connect();
    return {
      async query<T extends Record<string, unknown>>(
        text: string,
        params: readonly unknown[] = [],
      ) {
        const result = await client.query(text, [...params]);
        return result.rows as T[];
      },
      close: () => client.end(),
    };
  };
}
