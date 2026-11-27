import pg from 'pg';
import type { Connect } from './database';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * TLS for the connection: always on for remote hosts, with certificate verification
 * (in Workers the runtime verifies the server certificate during STARTTLS). A connection
 * string that names an `sslmode` decides for itself; local test databases connect without TLS.
 */
export function tlsFor(connectionString: string): boolean | undefined {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return true;
  }
  if (url.searchParams.has('sslmode')) return undefined;
  return !LOCAL_HOSTS.has(url.hostname);
}

/**
 * Opens one connection per unit of work with node-postgres. In Cloudflare Workers this
 * uses TCP sockets (nodejs_compat); with a Hyperdrive binding, Hyperdrive pools the
 * connections. Sockets are created inside the request, never at module scope.
 */
export function pgConnector(connectionString: string, options: { tls?: boolean } = {}): Connect {
  const ssl = options.tls ?? tlsFor(connectionString);
  return async () => {
    const client = new pg.Client({
      connectionString,
      connectionTimeoutMillis: 5000,
      application_name: 'ngg-simulation-studio',
      ...(ssl === undefined ? {} : { ssl }),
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
