import { describe, expect, it } from 'vitest';
import { lintSql, splitStatements } from '../scripts/lint-migrations.ts';
import { migrationFiles, readSql } from './harness';

describe('migration safety linter', () => {
  it('passes the reviewed migrations', () => {
    for (const file of migrationFiles()) {
      expect(lintSql(readSql('migrations', file), file), file).toEqual([]);
    }
  });

  it('keeps dollar-quoted bodies inside one statement', () => {
    const statements = splitStatements(
      "create function ngg_simulation.f() returns int language sql as $$ select 1; select 2 $$; select ';'",
    );
    expect(statements).toHaveLength(2);
  });

  it.each([
    ['drop table public.crm_notes', 'no DROP'],
    ['truncate ngg_simulation.audit_events', 'TRUNCATE'],
    ['alter table auth.users add column flag int', 'allow-list'],
    [
      'create trigger on_signup after insert on auth.users for each row execute function ngg_simulation.f()',
      'allow-list',
    ],
    ['grant select on public.crm_notes to ngg_simulation_api', 'outside ngg_simulation'],
    ['grant usage on schema ngg_simulation to anon', 'allow-list'],
    ["insert into storage.buckets (id, name) values ('x', 'x')", 'allow-list'],
    [
      'create policy broad on storage.objects for select to authenticated using (true)',
      'allow-list',
    ],
    [
      "create policy ngg_simulation_objects_x on storage.objects as restrictive for select to authenticated using (bucket_id in ('ngg-simulation-knowledge', 'ngg-simulation-assets'))",
      'restrictive',
    ],
    ['alter default privileges grant execute on functions to public', 'default privileges'],
    ['create extension pg_cron', 'extensions'],
    [
      "create function ngg_simulation.f() returns int language sql security definer as 'select 1'",
      'search_path',
    ],
    [
      "create function ngg_simulation.f() returns bigint language sql set search_path = '' as $$ select count(*) from public.crm_notes $$",
      'function bodies',
    ],
    [
      "create function ngg_simulation.f() returns void language plpgsql set search_path = '' as $$ begin execute format('drop table %I', 'x'); end $$",
      'dynamic SQL',
    ],
    ['alter role postgres set statement_timeout = 0', 'allow-list'],
    ['do $guard$ begin delete from auth.users; end $guard$', 'read-only'],
  ])('rejects: %s', (sql, rule) => {
    const findings = lintSql(sql, 'example.sql');
    expect(findings.map((finding) => finding.rule).join(' | ')).toContain(rule);
  });

  it('rejects the rollback and optional files as migrations', () => {
    expect(
      lintSql(readSql('rollback', 'ngg_simulation_rollback.sql'), 'rollback').length,
    ).toBeGreaterThan(0);
    expect(
      lintSql(readSql('optional', 'ngg_simulation_storage_isolation_guard.sql'), 'guard').length,
    ).toBeGreaterThan(0);
  });
});
