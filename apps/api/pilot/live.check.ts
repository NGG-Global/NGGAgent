import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatReport, runLiveCheck } from './live-check';

/**
 * Controlled live-provider Hebrew check (docs/DEPLOYMENT.md, step V3). Runs ONLY when:
 *   - NGG_LIVE_CHECK_APPROVED=yes: the developer approved this specific run (it uses free
 *     provider quota on the deployed environment, under its normal limits), and
 *   - NGG_PILOT_LINK is a participant link to a FICTIONAL simulation on that environment,
 *     created for the check (NGG_PILOT_CODE if the link has an access code).
 * Set NGG_PILOT_DELETE=yes to delete the conversation afterwards; by default it stays so that
 * reviewers can read it on the simulation's results page.
 *
 *   NGG_LIVE_CHECK_APPROVED=yes NGG_PILOT_LINK=https://.../join/<token> npm run pilot:live-check -w @ngg/api
 */
const approved = process.env.NGG_LIVE_CHECK_APPROVED === 'yes';
const link = process.env.NGG_PILOT_LINK ?? '';

describe('live Hebrew check', () => {
  it.skipIf(!approved || !link)('plays one fictional conversation and reports', async () => {
    const report = await runLiveCheck({
      link,
      accessCode: process.env.NGG_PILOT_CODE,
      deleteAfter: process.env.NGG_PILOT_DELETE === 'yes',
      log: (line) => process.stdout.write(`${line}\n`),
    });
    const markdown = formatReport(report);
    const dir = new URL('./results/', import.meta.url);
    mkdirSync(dir, { recursive: true });
    const file = new URL(`live-check-${report.startedAt.replace(/[:.]/g, '-')}.md`, dir);
    writeFileSync(file, markdown);
    process.stdout.write(`${markdown}\n`);
    process.stdout.write(`Report written to ${file.pathname}\n`);
    expect(report.turns.length).toBeGreaterThan(0);
    expect(report.problems).toEqual([]);
  });

  it.skipIf(approved && link)('is skipped without approval and a link', () => {
    expect(approved && link).toBeFalsy();
  });
});
