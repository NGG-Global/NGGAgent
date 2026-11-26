-- =============================================================================
-- NGG Simulation Studio · OPTIONAL storage isolation guard. Not part of the standard
-- migrations; apply only if the pre-flight check (supabase/checks/preflight.sql,
-- section 4) lists a permissive policy on storage.objects that is not limited by
-- bucket_id. Such a policy, written by another application, would also apply to the
-- NGG buckets, because permissive policies are combined with OR.
--
-- What it does: one RESTRICTIVE policy on storage.objects for anon and authenticated.
-- For rows in any other bucket it evaluates to true, so other applications' results do
-- not change. For rows in the NGG buckets it requires NGG membership as well, whatever
-- other policies allow.
--
-- Cost and coupling for other applications:
--   * Every anon or authenticated query on storage.objects evaluates
--     `bucket_id not in (...)` per row (a cheap comparison).
--   * Because PostgreSQL checks EXECUTE permission on functions named in a policy even
--     when they are not called, anon is granted USAGE on schema ngg_simulation and
--     EXECUTE on ngg_simulation.storage_object_access. These grants must stay in place
--     for as long as the policy exists; the rollback script drops the policy first.
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261126120400') then
    raise exception 'apply the five ngg_simulation migrations first';
  end if;
end
$guard$;

grant usage on schema ngg_simulation to anon;
grant execute on function ngg_simulation.storage_object_access(text, text, text) to anon;

create policy ngg_simulation_objects_isolation on storage.objects
  as restrictive
  for all to anon, authenticated
  using (
    bucket_id not in ('ngg-simulation-knowledge', 'ngg-simulation-assets')
    or ngg_simulation.storage_object_access(bucket_id, name, 'read')
  )
  with check (
    bucket_id not in ('ngg-simulation-knowledge', 'ngg-simulation-assets')
    or ngg_simulation.storage_object_access(bucket_id, name, 'insert')
  );

insert into ngg_simulation.schema_migrations (version, name) values ('optional-storage-guard', 'storage isolation guard');
