import { createApp, databaseConnector } from './app';
import { parseConfig } from './config';
import type { Bindings } from './config';

export { AiCoordinator } from './ai/coordinator/durable';

const app = createApp();

/** Minimal shapes of the Workers scheduled-event arguments used here. */
interface ScheduledContext {
  waitUntil(promise: Promise<unknown>): void;
}

/**
 * Cloudflare Worker entry point.
 * `scheduled` runs the data-retention job when a Cron Trigger is configured
 * (see wrangler.jsonc); it does nothing in demo mode or without a database.
 */
export default {
  fetch: app.fetch,
  scheduled(_event: unknown, env: Bindings, ctx: ScheduledContext) {
    const config = parseConfig(env);
    if (config.auth.mode !== 'supabase' || !config.databaseConfigured) return;
    ctx.waitUntil(runRetention(env));
  },
};

async function runRetention(env: Bindings): Promise<void> {
  const connect = databaseConnector(env);
  try {
    const connection = await connect();
    try {
      const [row] = await connection.query<{ result: Record<string, number> }>(
        'select ngg_simulation.apply_retention() as result',
      );
      // Organisations with a shorter transcript retention of their own (migration 11).
      const [organizations] = await connection.query<{ result: Record<string, number> }>(
        'select ngg_simulation.apply_organization_retention() as result',
      );
      // Quotations in feedback reports go with the transcript (migration 9).
      const [redacted] = await connection.query<{ result: Record<string, number> }>(
        'select ngg_simulation.redact_report_evidence() as result',
      );
      // Workshop waiting-room tickets, seven days after the workshop ends (migration 10).
      const [tickets] = await connection.query<{ removed: number }>(
        'select ngg_simulation.purge_workshop_tickets() as removed',
      );
      console.warn(
        JSON.stringify({
          event: 'retention_completed',
          ...row?.result,
          ...organizations?.result,
          ...redacted?.result,
          workshopTickets: Number(tickets?.removed ?? 0),
        }),
      );
    } finally {
      await connection.close();
    }
  } catch {
    console.error(JSON.stringify({ event: 'retention_failed' }));
  }
}
